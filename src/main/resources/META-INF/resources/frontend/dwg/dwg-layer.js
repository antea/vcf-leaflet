import "../leaflet-base";
import "../leaflet-type-converter";
import {dwgFontMapping} from "./dwg-font-mapping.js";
import {LeafletTypeConverter} from "../leaflet-type-converter.js";
import {computeCrsTransformation} from "./dwg-crs.js";
import {LoadingSpinner} from "./dwg-spinner.js";
import {collectHostEnv, createWorkerClient, isWorkerSupported} from "./dwg-worker-client.js";
import fileSaver from "file-saver";

const L = globalThis.L;

// Where the DrawingWeb engine files (DrawingWeb.js, DrawingWebWorker.js, ...) are served from.
const DEFAULT_ENGINE_PATH = "vcf-dwg/engine/";
// Script with the operations that run inside the worker (see `dwg-worker-client.js`).
const DEFAULT_WORKER_OPS_PATH = "vcf-dwg/dwg-worker-ops.js";
// Folder of the worker's virtual file system where DWGs and fonts are stored.
const ASSETS_FOLDER = "/assets";
// Fonts (relative to the engine folder) loaded into the worker before the DWG.
const FONT_FILES = [
    "fonts/antea/AnteaDefault.shx",
    "fonts/liberation/LiberationSans-Bold.ttf",
    "fonts/liberation/LiberationSans-BoldItalic.ttf",
    "fonts/liberation/LiberationSans-Italic.ttf",
    "fonts/liberation/LiberationSans-Regular.ttf",
    "fonts/liberation/LiberationSansNarrow-Regular.ttf",
    "fonts/carlito/Carlito-Regular.ttf",
];
// Font used for text styles whose font is not in the font mapping (one of FONT_FILES).
const DEFAULT_FALLBACK_FONT = {fileName: "AnteaDefault.shx", typeface: ""};
// Size of the canvas (CSS pixels) while the map has no size yet.
const DEFAULT_CANVAS_SIZE = {x: 800, y: 600};
// The first view sync renders once with a view this much bigger than the visible area.
const PRE_TESSELLATION_ZOOM_FACTOR = 0.001;
const WHITE = 0xFFFFFF;

/** Returns the absolute URL of `option`, or `fallback` (already absolute) when the option is not set. */
function resolveUrl(option, fallback) {
    return option ? new URL(option, document.baseURI).href : fallback;
}

/** Returns the absolute URL of the engine folder, always ending with "/". */
function normalizeEngineUrl(engineUrl) {
    let base = engineUrl || DEFAULT_ENGINE_PATH;
    if (!base.endsWith("/")) {
        base += "/";
    }
    return new URL(base, document.baseURI).href;
}

/** Size of the canvas backing store in device pixels for a map of `size` CSS pixels. */
function toDevicePixels(size) {
    const dpr = window.devicePixelRatio || 1;
    return {
        width: Math.max(1, Math.round(size.x * dpr)),
        height: Math.max(1, Math.round(size.y * dpr)),
    };
}

/**
 * Implementation of the Leaflet {@link L.Layer} that allows rendering a DWG using the DrawingWeb engine
 * in a Web Worker.
 *
 * Overview:
 *  - `onAdd` / `onRemove`   create / destroy the canvas and the worker.
 *  - `_initViewer`          starts the worker, loads the operations and the fonts, then the DWG.
 *  - `loadFileFromUrl`      opens a DWG and configures the Leaflet CRS to match its extents.
 *  - `_sync`                keeps the DrawingWeb camera in step with the Leaflet map.
 *  - `replaceFonts`, `replaceWipeouts`, `downloadPdf`, `setBackgroundColor` are public features.
 *
 * Asynchronous methods compare `_generation` after each await: it changes whenever the layer is
 * added or removed, so work started by a previous incarnation of the layer is dropped.
 */
L.DwgLayer = L.Layer.extend({
    /** Creates the layer. `url` is the DWG to show, `backgroundColor` is a 0xBBGGRR number. */
    initialize(url, backgroundColor, options) {
        this._dwgUrl = url;
        this._backgroundColor = backgroundColor;

        this._leafletConverter = new LeafletTypeConverter(L);
        L.setOptions(this, options);

        this._workerClient = null;
        this._canvas = null;
        this._container = null;
        this._spinner = null;
        this._ready = false;
        this._generation = 0;
        this._syncRequest = null;
        this._resetSyncState();
    },

    /** Forgets everything the view synchronization remembers about the current canvas. */
    _resetSyncState() {
        this._canvasSize = null;
        this._zoomTarget = null;
        this._syncing = false;
        this._syncAgain = false;
        this._preTessellated = false;
    },

    /** Leaflet hook: builds the container and canvas, then starts the viewer. */
    onAdd(map) {
        this._map = map;
        this._ready = false;
        this._generation++;
        this._resetSyncState();

        this._spinner = new LoadingSpinner();
        this._container = this._createContainer(this._spinner.element);
        map.getContainer().appendChild(this._container);

        this._canvas = this._createCanvas(map.getSize());
        this._container.appendChild(this._canvas);

        // The spinner covers the whole start-up, including the download of the wasm engine.
        this._withLoading(() => this._initViewer()).catch((e) => this._reportError(e));

        map.on("move moveend zoomend", this._scheduleSync, this);
        map.on("resize", this._scheduleSync, this);
        return this;
    },

    /** Creates the full-size, click-through element that holds the canvas and the spinner. */
    _createContainer(spinnerElement) {
        const container = L.DomUtil.create("div", "leaflet-oda-native-layer");
        Object.assign(container.style, {
            width: "100%",
            height: "100%",
            pointerEvents: "none",
        });
        container.appendChild(spinnerElement);
        return container;
    },

    /** Creates the canvas whose control is later handed to the worker. */
    _createCanvas(mapSize) {
        const size = {x: mapSize.x || DEFAULT_CANVAS_SIZE.x, y: mapSize.y || DEFAULT_CANVAS_SIZE.y};
        const {width, height} = toDevicePixels(size);

        const canvas = document.createElement("canvas");
        canvas.tabIndex = -1;
        canvas.width = width;
        canvas.height = height;
        Object.assign(canvas.style, {
            pointerEvents: "none",
            display: "block",
            width: size.x + "px",
            height: size.y + "px",
        });
        this._canvasSize = {width, height};
        return canvas;
    },

    /** Leaflet hook: stops pending work, destroys the worker and removes the DOM elements. */
    onRemove(map) {
        this._generation++;
        this._ready = false;

        map.off("move moveend zoomend", this._scheduleSync, this);
        map.off("resize", this._scheduleSync, this);

        if (this._syncRequest !== null) {
            cancelAnimationFrame(this._syncRequest);
            this._syncRequest = null;
        }

        if (this._workerClient) {
            try {
                this._workerClient.destroy();
            } catch (err) {
                console.warn("[DwgLayer] Failed to destroy worker:", err);
            }
            this._workerClient = null;
        }

        this._spinner?.dispose();
        this._spinner = null;
        this._canvas?.remove();
        this._canvas = null;
        this._container?.remove();
        this._container = null;

        this._resetSyncState();
    },

    /** Runs the operation `name` of the worker (see `dwg-worker-ops.js`). */
    _run(name, params) {
        return this._workerClient.run(name, params);
    },

    /** Enables or disables all the user interactions (panning and zooming) of the map. */
    _setMapInteractive(enabled) {
        const map = this._map;
        if (!map) return;
        const action = enabled ? "enable" : "disable";
        for (const handler of ["dragging", "scrollWheelZoom", "doubleClickZoom", "touchZoom", "boxZoom", "keyboard"]) {
            map[handler]?.[action]();
        }
        // Disable the zoom control, if present.
        this._setZoomControlEventsEnabled(enabled);
    },

    /**
     * Enables or disables the zoom controls of the map.
     */
    _setZoomControlEventsEnabled(enabled) {
        const map = this._map;
        if (!map) return;

        const zoomControl = map.zoomControl;
        if (!zoomControl) return;

        const container = zoomControl.getContainer();
        if (!container) return;

        container.style.pointerEvents = enabled ? '' : 'none';
        container.style.opacity = enabled ? '' : '0.5';
        container.setAttribute('aria-disabled', String(!enabled));
    },

    /** Logs a client-side error and fires the dwg_error event. */
    _reportError(error) {
        console.error("[DwgLayer]", error);
        if (error && error._dwgReported) return;
        const message = error && error.message ? error.message : String(error);
        this.fire("dwg_error", {message: message});
    },

    /** Runs `task` while the spinner is shown and the map interactions are disabled. */
    async _withLoading(task) {
        this._loadingCount = (this._loadingCount || 0) + 1;
        if (this._loadingCount === 1) {
            this._setMapInteractive(false);
            this.fire("dwg_loading_start");
        }
        this._spinner?.show();
        try {
            return await task();
        } finally {
            this._spinner?.hide();
            this._loadingCount--;
            if (this._loadingCount === 0) {
                this._setMapInteractive(true);
                this.fire("dwg_loading_end");
            }
        }
    },

    /**
     * Opens a DWG in the worker, then adapts the Leaflet CRS, bounds and view to its extents.
     */
    async loadFileFromUrl(newUrl = this._dwgUrl) {
        return this._withLoading(async () => {
            if (!this._workerClient) return;
            const generation = this._generation;
            const isStale = () => generation !== this._generation;
            this._ready = false;
            this._dwgUrl = newUrl;

            const resolvedDwgUrl = new URL(this._dwgUrl, document.baseURI).href;
            const dwgUrlInBase64 = btoa(this._dwgUrl);

            const {extmin, extmax} = await this._run("loadDwg", [
                resolvedDwgUrl,
                ASSETS_FOLDER + "/" + dwgUrlInBase64,
                this._fetchCredentials(),
            ]);
            if (isStale()) return;

            await this.replaceFonts(dwgFontMapping);
            if (isStale()) return;

            this._fitMapToExtents(dwgUrlInBase64, extmin, extmax);

            await this._applyBackgroundColor();
            if (isStale()) return;

            this._ready = true;
            this._canvasSize = null;
            this._preTessellated = false;
            await this._sync();
        });
    },

    /** Makes the map use the drawing coordinates, limits it to the drawing and centers it. */
    _fitMapToExtents(crsName, extmin, extmax) {
        const originX = (extmax.x + extmin.x) / 2.0;
        const originY = (extmax.y + extmin.y) / 2.0;
        const width = extmax.x - extmin.x;
        const height = extmax.y - extmin.y;

        const {a, b, c, d} = computeCrsTransformation(originX, originY, width, height);
        this._map.options.crs = this._leafletConverter.addCustomSimpleCrsFrom(
            crsName,
            extmin.x,
            extmin.y,
            extmax.x,
            extmax.y,
            a,
            b,
            c,
            d
        );

        this._map.setMaxBounds(new L.LatLngBounds(new L.LatLng(extmin.y, extmin.x), new L.LatLng(extmax.y, extmax.x)));
        this._map.setView(new L.LatLng(originY, originX), 0);
    },

    _fetchCredentials() {
        return this.options.fetchCredentials || "same-origin";
    },

    /** Downloads a font into the worker so the engine can use it. */
    async loadFontFromUrl(fontUrl, fontName) {
        if (!this._workerClient) return;
        await this._run("loadFont", [
            new URL(fontUrl, document.baseURI).href,
            ASSETS_FOLDER + "/" + fontName,
            fontName,
            this._fetchCredentials(),
        ]);
    },

    /**
     * Exports the drawing as PDF (with white wipeouts) and downloads it. `settings` is an optional
     * object with the export options, see `exportPdfBytes` in dwg-worker-ops.js.
     */
    async downloadPdf(filename = "drawing.pdf", settings) {
        if (!this._workerClient) return;
        const pdfBackground = settings && settings.backgroundColor != null ? settings.backgroundColor : WHITE;
        await this.replaceWipeouts(pdfBackground);
        const bytes = await this._run("exportPdfBytes", [filename, settings || null]);
        await this.replaceWipeouts(this._backgroundColor);
        fileSaver.saveAs(new Blob([bytes], {type: "application/pdf"}), filename);
    },

    /** Changes the background color (0xBBGGRR) of the drawing. */
    setBackgroundColor(color) {
        this._backgroundColor = color;
        this._applyBackgroundColor().catch((err) => this._reportError(err));
    },

    /** Sends the current background color to the worker and redraws if the drawing is ready. */
    async _applyBackgroundColor() {
        if (this._backgroundColor == null || !this._workerClient) return;
        await this._withLoading(async () => {
            await this._run("applyBackgroundColor", [this._backgroundColor, this._ready]);
            // We want to perform the tessellation to have high details when we zoom in.
            this._preTessellated = false;
            if (this._ready) {
                await this._sync();
            }
        });
    },

    /**
     * Replaces the fonts used by the drawing text styles. `fontMap` is a Map or object of
     * `sourceFile -> {fileName, typeface, ...}`. Resolves with the number of styles changed.
     */
    async replaceFonts(fontMap, {caseInsensitive = true, defaultFallback = DEFAULT_FALLBACK_FONT} = {}) {
        if (!this._workerClient) return 0;
        const entries = fontMap instanceof Map ? Array.from(fontMap.entries()) : Object.entries(fontMap || {});
        return this._run("replaceFonts", [entries, {caseInsensitive, defaultFallback}]);
    },

    /** Replaces wipeouts with hatches painted with `bgColor`. Resolves with how many were handled. */
    async replaceWipeouts(bgColor, {includeBlocks = true} = {}) {
        if (!this._workerClient) return 0;
        return this._run("replaceWipeouts", [bgColor, includeBlocks]);
    },

    /** Starts the worker, loads the worker operations and the fonts, then opens the DWG. */
    async _initViewer() {
        if (!isWorkerSupported()) {
            throw new Error("OffscreenCanvas / Web Worker is not supported in this browser");
        }

        const generation = this._generation;
        const isStale = () => generation !== this._generation;
        const base = normalizeEngineUrl(this.options.engineUrl);

        const client = await createWorkerClient(this._canvas, {
            jsUrl: resolveUrl(this.options.drawingWebJsUrl, base + "DrawingWeb.js"),
            workerUrl: resolveUrl(this.options.workerUrl, base + "DrawingWebWorker.js"),
            notationJsUrl: resolveUrl(this.options.notationJsUrl, base + "notation.js"),
            env: collectHostEnv(),
        });

        if (isStale()) {
            client.destroy();
            return;
        }

        this._workerClient = client;
        client.onStatus((status, detail) => console.log("[ODA WORKER STATUS]", status, detail));
        client.onError((msg, error) => {
            console.error("[ODA WORKER ERROR]", msg);
            if (error) error._dwgReported = true; // avoid firing it twice when the rejection is caught later
            this.fire("dwg_error", {message: String(msg)});
        });

        // Load our worker-side operations, then create the folder where files are stored.
        const workerOpsUrl = resolveUrl(
            this.options.workerOpsUrl,
            new URL(DEFAULT_WORKER_OPS_PATH, document.baseURI).href
        );
        await client.loadOps(workerOpsUrl);
        if (isStale()) return;

        await this._run("ensureDir", [ASSETS_FOLDER]);
        if (isStale()) return;

        for (const fontPath of FONT_FILES) {
            await this.loadFontFromUrl(base + fontPath, fontPath.split("/").pop());
            if (isStale()) return;
        }

        await this.loadFileFromUrl();
    },

    /** Returns the map corners (top-left, bottom-right) to show, using the zoom target while a zoom animates. */
    _visibleArea(map) {
        const size = map.getSize();
        const target = map._animatingZoom ? this._zoomTarget : null;
        if (!target) {
            return {topLeft: map.containerPointToLatLng([0, 0]), bottomRight: map.containerPointToLatLng(size)};
        }
        const origin = map.project(target.center, target.zoom).subtract(size.multiplyBy(0.5));
        return {
            topLeft: map.unproject(origin, target.zoom),
            bottomRight: map.unproject(origin.add(size), target.zoom),
        };
    },

    /**
     * Makes the DrawingWeb camera show the same area as the Leaflet map.
     * Only one sync runs at a time; if the map moves meanwhile, another one is queued.
     */
    async _sync() {
        const map = this._map;
        const client = this._workerClient;
        if (!this._ready || !map || !client || !this._canvas) {
            return;
        }
        if (this._syncing) {
            this._syncAgain = true;
            return;
        }
        this._syncing = true;
        const generation = this._generation;
        const isStale = () => generation !== this._generation;

        try {
            this._resizeCanvasIfNeeded(map.getSize());

            const {topLeft, bottomRight} = this._visibleArea(map);
            const visibleWidth = Math.abs(bottomRight.lng - topLeft.lng);
            const visibleHeight = Math.abs(topLeft.lat - bottomRight.lat);

            if (visibleWidth > 0 && visibleHeight > 0) {
                const cx = (topLeft.lng + bottomRight.lng) / 2;
                const cy = (topLeft.lat + bottomRight.lat) / 2;
                const shouldPreTessellate = !this._preTessellated;
                this._preTessellated = true;
                await this._run("syncView", [
                    cx,
                    cy,
                    visibleWidth,
                    visibleHeight,
                    shouldPreTessellate,
                    PRE_TESSELLATION_ZOOM_FACTOR,
                ]);
            }
        } catch (error) {
            if (!isStale()) {
                this._reportError(error);
            }
        } finally {
            if (!isStale()) {
                this._syncing = false;
                if (this._syncAgain) {
                    this._syncAgain = false;
                    this._scheduleSync();
                }
            }
        }
    },

    /** Resizes the canvas (and the engine view) when the map size changed since the last sync. */
    _resizeCanvasIfNeeded(mapSize) {
        const {width, height} = toDevicePixels(mapSize);
        if (this._canvasSize && this._canvasSize.width === width && this._canvasSize.height === height) {
            return;
        }
        this._canvas.style.width = mapSize.x + "px";
        this._canvas.style.height = mapSize.y + "px";
        this._workerClient.resize(width, height);
        this._canvasSize = {width, height};
    },

    /** Requests a sync on the next animation frame (several map events become one sync). */
    _scheduleSync() {
        if (!this._ready || this._syncRequest !== null) {
            return;
        }
        this._syncRequest = requestAnimationFrame(() => {
            this._syncRequest = null;
            this._sync();
        });
    },
});

L.dwgLayer = function (url, backgroundColor, options) {
    return new L.DwgLayer(url, backgroundColor, options);
};
