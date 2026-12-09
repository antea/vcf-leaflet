/**
 * Operations executed INSIDE the DrawingWeb Web Worker.
 *
 * This file is loaded once per worker (the `loadOps` message of DrawingWebWorker.js calls
 * `importScripts` on it) and registers everything under `self.VcfDwgOps`. After that, the
 * page only has to ask the worker to run an operation by name (the `run` message), so no
 * function source code travels through `postMessage`.
 *
 * Every operation has the same signature:
 *
 *     operation(app, Module, FS, args)
 *
 *   - app    the DrawingWeb `App` instance owned by the worker
 *   - Module the DrawingWeb WASM module (OdDb* classes, OdString, ...)
 *   - FS     the Emscripten virtual file system
 *   - args   array with the operation arguments (documented on each operation)
 *
 * Rules for this file:
 *   - It runs in the worker: there is no `window`, `document` or Leaflet here.
 *   - Embind objects (OdDb*, OdGe*, OdString, ...) live in WASM memory. They are NOT
 *     garbage collected, so every object we create or open must be released with
 *     `release()`.
 */
(function (scope) {
    "use strict";

    if (scope.VcfDwgOps) {
        return; // already loaded in this worker
    }

    // ─── Small helpers ────────────────────────────────────────────────────────

    /** Releases an embind object. Safe to call with null/undefined or non-embind values. */
    function release(obj) {
        if (obj && typeof obj.delete === "function") {
            obj.delete();
        }
    }

    /** Calls `obj[method]()` only when the method exists in this DrawingWeb build. */
    function callIfPresent(obj, method, ...params) {
        return obj && typeof obj[method] === "function" ? obj[method](...params) : null;
    }

    /** Returns the current database of the open drawing, or null when nothing is open. */
    function getDb(app) {
        return callIfPresent(app, "getDb");
    }

    /** Splits a color stored as 0xBBGGRR into its red, green and blue channels. */
    function splitRgb(color) {
        return {r: color & 0xff, g: (color >> 8) & 0xff, b: (color >> 16) & 0xff};
    }

    /**
     * Opens the database object `objectId` (mode 0: read, 1: write), casts it to `Class` and
     * passes it to `callback`. Both the object and the cast are released afterwards.
     * Does nothing (returns undefined) when the object or the class is not available.
     */
    function withOpenedObject(objectId, mode, Class, callback) {
        const obj = callIfPresent(objectId, "openObject1", mode);
        const cast = obj && Class ? Class.cast(obj) : null;
        try {
            return cast ? callback(cast) : undefined;
        } finally {
            release(cast);
            release(obj);
        }
    }

    /** Calls `callback(iterator)` for every record of an embind iterator, then releases it. */
    function forEachInIterator(iterator, callback) {
        try {
            while (iterator && !iterator.done()) {
                callback(iterator);
                iterator.step(true, true);
            }
        } finally {
            release(iterator);
        }
    }

    /** Creates the folder (and its parents) in the virtual file system if it does not exist. */
    function ensureFolder(FS, folderPath) {
        if (folderPath && folderPath !== "/" && !FS.analyzePath(folderPath).exists) {
            FS.mkdirTree(folderPath);
        }
    }

    /** Returns the folder part of a file path ("/a/b/c.dwg" -> "/a/b"). */
    function parentFolder(filePath) {
        return filePath.substring(0, filePath.lastIndexOf("/")) || "/";
    }

    /** Downloads `url` into the virtual file system, unless the file is already there. */
    async function downloadToFs(FS, url, filePath, credentials) {
        ensureFolder(FS, parentFolder(filePath));
        if (FS.analyzePath(filePath).exists) return;

        const response = await fetch(url, {credentials: credentials || "same-origin"});
        if (!response.ok) {
            throw new Error("HTTP " + response.status + " fetching " + url);
        }
        FS.writeFile(filePath, new Uint8Array(await response.arrayBuffer()));
    }

    // ─── Files and fonts ──────────────────────────────────────────────────────

    /**
     * Makes sure a folder exists in the virtual file system.
     * args: [dirPath]
     */
    function ensureDir(app, Module, FS, args) {
        const [dirPath] = args;
        if (FS) ensureFolder(FS, dirPath);
        return true;
    }

    /**
     * Downloads a font into the virtual file system and registers it in the engine.
     * args: [fontUrl, fontPath, fontName, credentials]
     */
    async function loadFont(app, Module, FS, args) {
        const [fontUrl, fontPath, fontName, credentials] = args;
        await downloadToFs(FS, fontUrl, fontPath, credentials);
        if (fontName) callIfPresent(app, "registerFontFileName", fontName);
        return true;
    }

    /**
     * Downloads a DWG, opens it and returns its extents ({extmin, extmax}).
     * args: [dwgUrl, filePath, credentials, updateExtents]
     *   updateExtents: recompute the stored extents of the drawing before reading them
     *                  (default true; they are often stale in files saved by other tools)
     */
    async function loadDwg(app, Module, FS, args) {
        const [dwgUrl, filePath, credentials, updateExtents = false] = args;
        await downloadToFs(FS, dwgUrl, filePath, credentials);
        app.OpenFile(filePath);
        if (updateExtents) callIfPresent(getDb(app), "updateExt", false);
        return readExtents(app);
    }

    /** Reads the drawing extents as plain objects (embind points are released). */
    function readExtents(app) {
        return readExtentsFromDb(getDb(app));
    }

    /** Reads the drawing extents as plain objects (embind points are released). */
    function readExtentsFromDb(db) {
        let extmin = callIfPresent(db, "getEXTMIN");
        let extmax = callIfPresent(db, "getEXTMAX");
        try {
            if (areLudicrous(extmin, extmax)) {
                // The extents are missing
                // Release the embind objects.
                release(extmin);
                release(extmax);

                // Update the extents.
                db.updateExt(true);
                extmin = callIfPresent(db, "getEXTMIN");
                extmax = callIfPresent(db, "getEXTMAX");

                return {extmin: toPoint(extmin), extmax: toPoint(extmax)};
            } else {
                return {extmin: toPoint(extmin), extmax: toPoint(extmax)};
            }
        } finally {
            release(extmin);
            release(extmax);
        }
    }

    /**
     * Converts the given embind point to a plain object, which allows us to release the given embind point.
     */
    function toPoint(p) {
        return p ? {x: p.x, y: p.y, z: p.z || 0} : {x: 0, y: 0, z: 0};
    }

    /**
     * Indicates if the given extents are missing by checking if they are too big or too small.
     */
    function areLudicrous(extmin, extmax) {
        return Math.abs(extmin.x) > 1e15 || Math.abs(extmin.y) > 1e15
            || Math.abs(extmax.x) > 1e15 || Math.abs(extmax.y) > 1e15;
    }

    // ─── Fonts replacement ────────────────────────────────────────────────────

    /**
     * Replaces the fonts of every text style of the drawing, so fonts that are not
     * available in the browser fall back to ones we do ship.
     * args: [fontEntries, {caseInsensitive, defaultFallback}]
     *   fontEntries: array of [sourceFileName, {fileName, typeface, bold, italic, ...}]
     * Returns how many text styles were updated.
     */
    function replaceFonts(app, Module, FS, args) {
        const [fontEntries, options] = args;
        const {caseInsensitive = true, defaultFallback = {fileName: "", typeface: ""}} = options || {};

        // Font file names are compared by name only, ignoring the extension ("complex" matches "complex.shx").
        const normalizeKey = (name) => {
            if (!name) return "";
            const key = name.trim().replace(/\.[^./\\]*$/, "");
            return caseInsensitive ? key.toLowerCase() : key;
        };

        // Lookup table: normalized source font file name -> replacement configuration.
        const replacements = new Map();
        for (const [sourceFile, config] of fontEntries) {
            replacements.set(normalizeKey(sourceFile), config);
        }

        /** Decides which replacement (if any) applies to a font file name. */
        const findReplacement = (fileName) => {
            const lookupKey = normalizeKey(fileName);
            const alreadyFallback = defaultFallback && lookupKey === normalizeKey(defaultFallback.fileName);
            return replacements.get(lookupKey) || (fileName && !alreadyFallback ? defaultFallback : null);
        };

        const tableId = callIfPresent(getDb(app), "getTextStyleTableId");
        let updatedCount = 0;
        withOpenedObject(tableId, 0, Module.OdDbTextStyleTable, (table) => {
            forEachInIterator(callIfPresent(table, "newIterator", true, true), (iterator) => {
                withOpenedObject(iterator.getRecordId(), 1, Module.OdDbTextStyleTableRecord, (style) => {
                    if (applyFontReplacement(Module, style, findReplacement)) {
                        updatedCount++;
                    }
                });
            });
        });

        // MText entities can embed inline \f font codes that bypass the text style table.
        // Walk every block table record and rewrite those inline font references too.
        updatedCount += replaceMTextInlineFonts(app, Module, normalizeKey, findReplacement);

        return updatedCount;
    }

    /**
     * Rewrites inline \f font codes inside MText content strings.
     * Returns the number of MText entities whose content was changed.
     */
    function replaceMTextInlineFonts(app, Module, normalizeKey, findReplacement) {
        if (!Module.OdDbMText) return 0;

        const db = getDb(app);
        const blockTableId = callIfPresent(db, "getBlockTableId");
        let updatedCount = 0;
        try {
            withOpenedObject(blockTableId, 0, Module.OdDbBlockTable, (blockTable) => {
                forEachInIterator(callIfPresent(blockTable, "newIterator", true, true), (iterator) => {
                    const btrId = iterator.getRecordId();
                    try {
                        withOpenedObject(btrId, 0, Module.OdDbBlockTableRecord, (btr) => {
                            forEachInIterator(btr.newIterator(true, true, false), (entIter) => {
                                const entId = entIter.objectId();
                                try {
                                    withOpenedObject(entId, 1, Module.OdDbMText, (mtext) => {
                                        if (replaceMTextFontCodes(Module, mtext, findReplacement)) {
                                            updatedCount++;
                                        }
                                    });
                                } finally {
                                    release(entId);
                                }
                            });
                        });
                    } finally {
                        release(btrId);
                    }
                });
            });
        } finally {
            release(blockTableId);
        }
        return updatedCount;
    }

    /**
     * Rewrites all inline \f codes in one MText entity's content string.
     * \f codes look like: \fFontName|b0|i0|c0|p0;
     * Returns true if the content was changed.
     */
    function replaceMTextFontCodes(Module, mtext, findReplacement) {
        const contentOdStr = callIfPresent(mtext, "contents");
        if (!contentOdStr) return false;
        const content = contentOdStr.toString();
        release(contentOdStr);

        // Remove \f codes entirely so MText falls back to the text style's default font.
        const newContent = content.replace(/\\f([^|;\\{}]+)(\|[^;]*)?;/g, (match, fontName) => {
            const replacement = findReplacement(fontName.trim());
            if (!replacement) return match;

            const name = replacement.typeface || replacement.fileName || fontName.trim();
            const b = replacement.bold ? 1 : 0;
            const i = replacement.italic ? 1 : 0;
            const c = replacement.charset ?? 0;
            const p = replacement.pitchAndFamily ?? 0;
            console.log(`[REPLACING MTEXT FONT CODE] "${fontName}" -> "${name}"`);
            return `\\f${name}|b${b}|i${i}|c${c}|p${p};`;
        });

        if (newContent === content) return false;

        const newContentOdStr = new Module.OdString(newContent);
        try {
            mtext.setContents(newContentOdStr);
        } finally {
            release(newContentOdStr);
        }
        return true;
    }

    /**
     * Reads the typeface (font family) name of a text style, or "" when the engine build
     * does not expose it. Styles without a font file name are described by it alone.
     */
    function readTypeface(style) {
        for (const accessor of ["typeFace", "typeface", "fontName", "fontStyle"]) {
            try {
                const value = callIfPresent(style, accessor);
                if (value === null || value === undefined) continue;
                const text = value.toString().trim();
                release(value);
                if (text) return text;
            } catch (e) {
                // accessor needs arguments or is unsupported; try the next one
            }
        }
        return "";
    }

    /** Applies the matching replacement font to one text style. Returns true if it changed. */
    function applyFontReplacement(Module, style, findReplacement) {
        const styleName = style.getName().toString();
        const fileName = style.fileName().toString();
        // A style may have no font file and only name its font by typeface (e.g. "aehalf"):
        // look that name up too, so it is replaced like any other unavailable font.
        const lookupName = fileName || readTypeface(style);
        const replacement = findReplacement(lookupName);

        if (!replacement) {
            console.log("[SKIPPED FONT]", lookupName, styleName, style.bigFontFileName().toString());
            return false;
        }

        console.log(`[REPLACING FONT] Style "${styleName}": ${lookupName} -> ${replacement.fileName} xScale:${replacement.xScaleMultiplier}`);
        const fileOdStr = new Module.OdString(replacement.fileName);
        const typefaceOdStr = new Module.OdString(replacement.typeface);
        try {
            const applyFont = () => style.setFont(
                typefaceOdStr,
                replacement.bold ?? false,
                replacement.italic ?? false,
                replacement.charset ?? 0,
                replacement.pitchAndFamily ?? 0
            );
            if (replacement.typeface) {
                style.setFileName(fileOdStr);
                applyFont();
            } else {
                // SHX font: setFont clears the style's file name, so it must run BEFORE
                // setFileName, otherwise the style ends up with an empty font file.
                applyFont();
                style.setFileName(fileOdStr);
            }
            if (typeof replacement.xScaleMultiplier === "number") {
                style.setXScale(style.xScale() * replacement.xScaleMultiplier);
            }
            return true;
        } finally {
            release(fileOdStr);
            release(typefaceOdStr);
        }
    }

    // ─── Wipeouts replacement ─────────────────────────────────────────────────
    //
    // A WIPEOUT masks what is behind it with the background color, but the engine
    // does not render it the way we need. We hide each wipeout and put a solid HATCH
    // with the same outline right above it. The created hatches are remembered in
    // `wipeoutState` so that a later call (e.g. a background color change)
    // only has to recolor them instead of rebuilding them.

    /** {dbPtr, hatchIds, initialized} of the open drawing, or null before the first replacement. */
    let wipeoutState = null;

    /** Returns the wipeout state of the open drawing, resetting it if another drawing was opened. */
    function getWipeoutState(db) {
        const dbPtr = db.$$ ? db.$$.ptr : 0;
        if (!wipeoutState || wipeoutState.dbPtr !== dbPtr) {
            if (wipeoutState) wipeoutState.hatchIds.forEach(release);
            wipeoutState = {dbPtr, hatchIds: [], initialized: false};
        }
        return wipeoutState;
    }

    /** Paints every given hatch with the (r, g, b) color. */
    function recolorHatches(Module, hatchIds, {r, g, b}) {
        if (!hatchIds || hatchIds.length === 0 || !Module.OdCmColor || !Module.OdDbHatch) return;

        const color = new Module.OdCmColor();
        try {
            color.setRGB(r, g, b);
            for (const hatchId of hatchIds) {
                withOpenedObject(hatchId, 1, Module.OdDbHatch, (hatch) => {
                    hatch.setColor(color, false);
                    hatch.recordGraphicsModified(true);
                });
            }
        } finally {
            release(color);
        }
    }

    /**
     * Replaces the wipeouts of the drawing with hatches painted with the background color.
     * args: [bgColor, includeBlocks]
     *   includeBlocks: also process wipeouts inside block definitions, not only layouts
     * Returns the number of wipeouts replaced (or recolored when already replaced before).
     */
    function replaceWipeouts(app, Module, FS, args) {
        const [bgColor, includeBlocks] = args;
        const rgb = splitRgb(bgColor);

        const db = getDb(app);
        if (!db) return 0;
        const state = getWipeoutState(db);

        // Second and later calls: the hatches already exist, just recolor them.
        if (state.initialized) {
            recolorHatches(Module, state.hatchIds, rgb);
            return state.hatchIds.length;
        }
        // Marked BEFORE the work on purpose: if it fails midway, a retry must only recolor the
        // hatches that were already created instead of adding a second set above them.
        state.initialized = true;

        // First call: walk every block table record and replace its wipeouts.
        const blockTableId = callIfPresent(db, "getBlockTableId");
        let replacedCount = 0;
        try {
            withOpenedObject(blockTableId, 0, Module.OdDbBlockTable, (blockTable) => {
                forEachInIterator(callIfPresent(blockTable, "newIterator", true, true), (iterator) => {
                    const btrId = iterator.getRecordId();
                    try {
                        withOpenedObject(btrId, 1, Module.OdDbBlockTableRecord, (btr) => {
                            const isLayout = callIfPresent(btr, "isLayout") || false;
                            if (isLayout || includeBlocks) {
                                replacedCount += replaceWipeoutsInRecord(Module, btr, rgb, state);
                            }
                        });
                    } finally {
                        release(btrId);
                    }
                });
            });
        } finally {
            release(blockTableId);
        }
        return replacedCount;
    }

    /** Replaces all the wipeouts of one block table record. Returns how many were replaced. */
    function replaceWipeoutsInRecord(Module, btr, rgb, state) {
        const wipeoutIds = collectWipeoutIds(btr);
        if (wipeoutIds.length === 0) return 0;

        // The sort table lets us draw each hatch right above its wipeout.
        const sortentsObj = callIfPresent(btr, "getSortentsTable", true);
        const sortents = sortentsObj && Module.OdDbSortentsTable ? Module.OdDbSortentsTable.cast(sortentsObj) : null;

        let replacedCount = 0;
        try {
            for (const wipeoutId of wipeoutIds) {
                if (replaceWipeout(Module, btr, wipeoutId, sortents, rgb, state)) {
                    replacedCount++;
                }
            }
        } finally {
            release(sortents);
            release(sortentsObj);
        }
        return replacedCount;
    }

    /** Returns the ids of all WIPEOUT entities of a block table record (caller must release them). */
    function collectWipeoutIds(btr) {
        const wipeoutIds = [];
        forEachInIterator(btr.newIterator(true, true, false), (entIter) => {
            const entId = entIter.objectId();
            const rxClass = callIfPresent(entId, "objectClass");
            const dxfName = rxClass && typeof rxClass.dxfName === "function" ? rxClass.dxfName().toString() : "";
            if (dxfName === "WIPEOUT") {
                wipeoutIds.push(entId);
            } else {
                release(entId);
            }
        });
        return wipeoutIds;
    }

    /**
     * Hides one wipeout and adds a solid hatch with its outline above it.
     * Always releases `wipeoutId`. Returns true if the wipeout was replaced.
     */
    function replaceWipeout(Module, btr, wipeoutId, sortents, rgb, state) {
        const gripPts = new Module.OdGePoint3dArray();
        try {
            const replaced = withOpenedObject(wipeoutId, 1, Module.OdDbEntity, (ent) => {
                // The grip points of a wipeout are the vertices of its outline.
                if (typeof ent.getGripPoints === "function") {
                    ent.getGripPoints(gripPts);
                }
                if (gripPts.size() < 3) return false;

                const hatchId = appendSolidHatch(Module, btr, ent, gripPts, rgb);
                if (hatchId) {
                    if (sortents) moveAbove(Module, sortents, hatchId, wipeoutId);
                    state.hatchIds.push(hatchId); // kept (not released) to be recolored later
                }
                ent.setVisibility(1, false);
                return true;
            });
            return replaced === true;
        } finally {
            release(gripPts);
            release(wipeoutId);
        }
    }

    /** Creates a solid hatch following `points`, adds it to `btr` and returns its id. */
    function appendSolidHatch(Module, btr, ent, points, {r, g, b}) {
        const vertices = new Module.OdGePoint2dArray();
        const bulges = new Module.OdGeDoubleArray();
        const hatch = Module.OdDbHatch.createObject();
        const color = new Module.OdCmColor();
        const solidName = new Module.OdString("SOLID");
        try {
            for (let i = 0; i < points.size(); i++) {
                const pt3d = points.get(i);
                const pt2d = new Module.OdGePoint2d(pt3d.x, pt3d.y);
                try {
                    vertices.push_back(pt2d);
                    bulges.push_back(0); // straight segments only
                } finally {
                    release(pt2d);
                    release(pt3d);
                }
            }
            color.setRGB(r, g, b);
            hatch.setColor(color, false);
            hatch.setLayer1(ent.layerId(), false, true);
            hatch.setPattern(1, solidName);
            hatch.setHatchStyle(0);
            hatch.appendLoop1(3, vertices, bulges);
            hatch.evaluateHatch(false);
            return btr.appendOdDbEntity(hatch);
        } finally {
            release(solidName);
            release(color);
            release(hatch);
            release(bulges);
            release(vertices);
        }
    }

    /** Moves `entityId` right above `targetId` in the draw order. */
    function moveAbove(Module, sortents, entityId, targetId) {
        const ids = new Module.OdDbObjectIdArray();
        try {
            ids.push_back(entityId);
            sortents.moveAbove(ids, targetId);
        } finally {
            release(ids);
        }
    }

    // ─── Background color ─────────────────────────────────────────────────────

    /**
     * Sets the background color of the device, its palette and the wipeout replacement
     * hatches (created here on the first call, see `replaceWipeouts`). When the drawing
     * is ready it also forces a redraw.
     * args: [bgColor, isReady]
     */
    function applyBackgroundColor(app, Module, FS, args) {
        const [bgColor, isReady] = args;
        if (bgColor == null) return false;
        const device = callIfPresent(app, "getDevice");
        if (!device) return false;

        callIfPresent(device, "setBackgroundColor", bgColor);
        applyPalette(Module, device, bgColor);

        // Creates the replacement hatches the first time and only recolors them afterwards.
        replaceWipeouts(app, Module, FS, [bgColor, true]);

        if (isReady) invalidateModelAndGsDevice(app, device);
        return true;
    }

    /** Builds the AutoCAD palette for the background color and gives it to the device. */
    function applyPalette(Module, device, bgColor) {
        const palette = typeof Module.odcmAcadPalette === "function" ? Module.odcmAcadPalette(bgColor) : null;
        if (!palette) return;
        callIfPresent(device, "setLogicalPalette", palette, 256);
        release(palette);
    }

    /** Invalidates the gsModel and the device. */
    function invalidateModelAndGsDevice(app, device) {
        const db = getDb(app);
        const spaceId = callIfPresent(db, "currentSpaceId");
        const spaceDrawable = callIfPresent(spaceId, "safeOpenObject", 0, false);
        const view = callIfPresent(device, "viewAt", 0);
        const gsModel = view && spaceDrawable ? callIfPresent(view, "getModel", spaceDrawable) : null;
        try {
            callIfPresent(gsModel, "invalidate", 0);
            callIfPresent(device, "invalidate");
        } finally {
            release(spaceDrawable);
            release(spaceId);
        }
    }

    // ─── PDF export ───────────────────────────────────────────────────────────

    /**
     * Exports the drawing as PDF and returns its bytes as a `Uint8Array`
     * (structured clone moves it through `postMessage` without converting it).
     * args: [filename, settings?]
     *   settings  optional export options. Without them the build's own `app.exportPdf` is used.
     *            backgroundColor (0xBBGGRR) background of the PDF (the palette is adapted to it)
     *            grayscale                 true to export in grayscale
     *            mono                      true to export in mono (only black and white colors)
     */
    function exportPdfBytes(app, Module, FS, args) {
        const [filename, settings] = args;
        if (settings && typeof settings === "object" && Object.keys(settings).length > 0) {
            exportPdfWithSettings(app, Module, FS, filename, settings);
        }
        return FS.readFile(filename, {encoding: "binary"});
    }

    /** Sets the PDF export parameters for the given (expanded) settings. */
    function applyPdfParams(Module, params, settings) {
        // Export Flags (See DrawingWeb.d.ts - PDFExportFlags)
        params.setExportFlags(
            1                   // kEmbededTTF (From TilesConverter)
            | 4                 // kSHXTextAsGeometry (From TilesConverter)
            | 8                 // kSimpleGeomOptimization
            | 16                // kEnableLayers
            | 32                // kIncludeOffLayers (From TilesConverter)
            | 64                // kEmbededOptimizedTTF
            | 256               // kFlateCompression
            | 2048);            // kZoomToExtentsMode

        // Set color policy.
        if (settings.colorPolicy) {
            if (settings.colorPolicy === 1) { // ColorPolicy.kMono
                settings.backgroundColor = 0xFFFFFF; // Mono color policy works only with white backgrounds.
            }
            // ColorPolicy allows us to set: no policy (all colors), grayscale, and mono (black and white).
            params.setColorPolicy(settings.colorPolicy);
        }

        // Set background color.
        if (settings.backgroundColor != null) {
            callIfPresent(params, "setBackground", settings.backgroundColor);
            const palette = typeof Module.odcmAcadPalette === "function"
                ? Module.odcmAcadPalette(settings.backgroundColor) : null;
            if (palette) {
                callIfPresent(params, "setPalette", palette);
                release(palette);
            }
        }
    }

    /** Writes the PDF `filename` into the virtual file system using the given export settings. */
    function exportPdfWithSettings(app, Module, FS, filename, options) {
        const db = getDb(app);
        if (!db) throw new Error("No drawing is open");
        if (!Module.Services || !Module.PdfExportModule) {
            throw new Error("PDF export settings are not available on this DrawingWeb build");
        }
        const settings = Object.assign({}, options);

        const services = new Module.Services();
        const exporter = Module.PdfExportModule.cast(services.loadModule("TD_PdfExport")).create();
        try {
            if (!exporter) throw new Error("Failed to create PDF exporter");
            const pdfParams = new Module.PDFExportParams();
            const buff = services.createStreamBuf(filename);
            const layouts = new Module.OdStringArray();
            const pageParams = new Module.OdGsPageParams();
            const pages = new Module.OdGsPageParamsArray();
            try {
                pdfParams.setVersion(17 /*kPDFv1_7*/);
                pdfParams.setOutput(buff);
                pdfParams.setTitle(new Module.OdString(filename));
                pdfParams.setAuthor(new Module.OdString("Antea srl"));
                pdfParams.setCreator(new Module.OdString("Antea Platform"));

                const params = pdfParams.asPDFExport2DParams();
                params.setDatabase(db);

                applyPdfParams(Module, params, settings);

                const layoutBlock = Module.OdDbBlockTableRecord.cast(db.getActiveLayoutBTRId().openObject1(0));
                const activeLayout = Module.OdDbLayout.cast(layoutBlock.getLayoutId().openObject1(0));
                layouts.push_back(new Module.OdString(activeLayout.getLayoutName().toString()));
                release(activeLayout);
                release(layoutBlock);
                params.setLayouts(layouts, null);

                // Find the aspect ratio of the drawing.
                const {extmin, extmax} = readExtentsFromDb(db);
                const width = extmax.x - extmin.x;
                const height = extmax.y - extmin.y;
                const aspectRatio = width / height;

                // We create a PDF file that is tall as an ISO A0 paper and wide as needed.
                const pageWidth = 210 * 4 * aspectRatio;
                const pageHeight = 210 * 4;
                pageParams.set(pageWidth, pageHeight, 0, 0, 0, 0);

                pages.push_back(pageParams);
                pdfParams.setPageParams(pages);
                pdfParams.pageParams().resize(1, pageParams);

                const errCode = exporter.exportPdf(pdfParams);
                if (errCode !== 0) {
                    throw new Error(`Export PDF error: ${exporter.exportPdfErrorCode(errCode)}`);
                }
            } finally {
                release(pages);
                release(pageParams);
                release(layouts);
                release(buff);
                release(pdfParams);
            }
            if (!FS.analyzePath(filename).exists) {
                throw new Error(`PDF file '${filename}' was not created successfully`);
            }
        } finally {
            release(exporter);
            services.unloadModule("TD_PdfExport");
        }
    }

    // ─── View synchronization ─────────────────────────────────────────────────

    /**
     * Points the DrawingWeb camera at the area currently visible in the Leaflet map.
     * args: [cx, cy, width, height, preTessellate, zoomFactor]
     *   cx, cy         center of the visible area (drawing coordinates)
     *   width, height  size of the visible area (drawing units)
     *   preTessellate  first sync only: render once with a zoomed-out view so the engine
     *                  builds the geometry cache before showing the real view
     *   zoomFactor     how much bigger than the visible area the pre-tessellation view is
     */
    function syncView(app, Module, FS, args) {
        const [cx, cy, width, height, preTessellate, zoomFactor] = args;
        const device = callIfPresent(app, "getDevice");
        const view = callIfPresent(device, "viewAt", 0);
        if (!view) return false;

        const projection = Module.Projection ? Module.Projection.kParallel : 0;
        const position = new Module.OdGePoint3d(cx, cy, 1);
        const target = new Module.OdGePoint3d(cx, cy, 0);
        const up = new Module.OdGeVector3d(0, 1, 0);
        try {
            if (preTessellate) {
                view.setView(position, target, up, width * zoomFactor, width * zoomFactor, projection);
                callIfPresent(app, "regenAll");
                callIfPresent(app, "Update");
            }
            view.setView(position, target, up, width, height, projection);
            callIfPresent(app, "Update");
        } finally {
            release(position);
            release(target);
            release(up);
        }
        return true;
    }

    // ─── Public registry and dispatcher ───────────────────────────────────────

    /** All the operations that the page can ask for, by name. */
    const OPERATIONS = {
        ensureDir,
        loadFont,
        loadDwg,
        replaceFonts,
        replaceWipeouts,
        applyBackgroundColor,
        exportPdfBytes,
        syncView,
    };

    /**
     * Runs the operation `request.name` with `request.params`. Errors are NOT caught here:
     * DrawingWebWorker.js replies with their message, stack trace (pointing into this file)
     * and the operation name. This is the single entry point used by the page, see
     * `runInWorker` in `dwg-worker-client.js`.
     *
     * request: {name, params}
     */
    function run(app, Module, FS, request) {
        const {name, params} = request;
        if (!Object.prototype.hasOwnProperty.call(OPERATIONS, name)) {
            throw new Error(`Unknown worker operation "${name}"`);
        }
        return OPERATIONS[name](app, Module, FS, params);
    }

    // The operations are exposed too, so they can be called by hand from the worker's
    // DevTools console, e.g. `VcfDwgOps.syncView(app, Module, FS, [0, 0, 100, 100, false, 0.001])`.
    scope.VcfDwgOps = Object.assign({run}, OPERATIONS);
})(self);
