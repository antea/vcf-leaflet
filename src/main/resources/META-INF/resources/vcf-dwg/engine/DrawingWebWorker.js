// Drawing inWEB Web Worker code.
// Usage: const worker = new Worker('<path-to>/DrawingWebWorker.js');
//
// Messages understood by this worker (all but `resize` / `destroy` are answered with a "reply"):
//   init     {canvas, drawingWebJsUrl, notationJsUrl, env}  starts the engine
//   loadOps  {url}                                          imports the operations script (dwg-worker-ops.js)
//   run      {name, params}                                 runs `self.VcfDwgOps.run(...)`, see dwg-worker-ops.js
//   resize   {width, height}                                resizes the canvas and the engine view
//   destroy                                                 forgets the engine instance
//
// Errors of `run` are replied as an object `{message, stack, operation}`; all the others as a string.

importScripts('worker-shims.js'); // restoreNavigator, installDomShims

let app = null;
let workerCanvas = null;
let pendingInitId;      // init reply id
let initSettled = true; // false only while an init is in flight; guards duplicate replies

// ─── Messages ────────────────────────────────────────────────────────────────

self.onmessage = function (e) {
    const {type, id, data} = e.data || {};
    switch (type) {
        case 'init':
            initWorker(data.canvas, data.drawingWebJsUrl, data.notationJsUrl, id, data.env);
            break;
        case 'loadOps':
            handleLoadOps(data.url, id);
            break;
        case 'run':
            handleRun(data, id);
            break;
        case 'resize':
            resize(data.width, data.height);
            break;
        case 'destroy':
            app = null;
            break;
    }
};

function reply(id, result, error) {
    if (id === undefined) return;
    self.postMessage({type: 'reply', id, result, error});
}

// postMessage throws (DataCloneError) on a value it cannot clone — an embind
// handle, for instance. Reject instead of leaving the caller's promise pending.
function replyValue(id, value) {
    try {
        reply(id, value);
    } catch (err) {
        reply(id, undefined, getErrorMessage(err));
    }
}

function postStatus(status, detail) {
    self.postMessage({type: 'status', status, detail});
}

function postError(message) {
    self.postMessage({type: 'error', message});
}

function getErrorMessage(err) {
    let msg = (err && err.message) ? err.message : String(err);
    try {
        if (typeof self.Module.getExceptionMessage === 'function')
            msg = self.Module.getExceptionMessage(err);
    } catch (e2) { /* not an engine exception: keep the plain message */
    }
    return msg;
}

function getFs() {
    if (typeof FS !== 'undefined' && FS) return FS;
    if (self.Module && self.Module.FS) return self.Module.FS;
    return null;
}

// ─── Operations from the page ────────────────────────────────────────────────

function handleLoadOps(url, id) {
    try {
        if (!self.VcfDwgOps) importScripts(url);
        reply(id, true);
    } catch (err) {
        reply(id, undefined, getErrorMessage(err));
    }
}

async function handleRun(request, id) {
    if (!app) {
        reply(id, undefined, 'App not initialized');
        return;
    }
    try {
        if (!self.VcfDwgOps) throw new Error('Worker operations are not loaded (missing "loadOps" message)');
        replyValue(id, await self.VcfDwgOps.run(app, self.Module, getFs(), request));
    } catch (err) {
        reply(id, undefined, {
            message: getErrorMessage(err),
            stack: err && err.stack ? err.stack : null,
            operation: request && request.name,
        });
    }
}

function resize(width, height) {
    if (!app) return;
    workerCanvas.width = width;
    workerCanvas.height = height;
    app.Resize(width, height);
}

// ─── Initialization ──────────────────────────────────────────────────────────

function completeInit() {
    if (initSettled) return;
    initSettled = true;
    const id = pendingInitId;
    pendingInitId = undefined;
    postStatus('ready', 'DrawingWeb initialized in Worker');
    reply(id, true);
}

function failInit(message) {
    if (initSettled) return;
    initSettled = true;
    const id = pendingInitId;
    pendingInitId = undefined;
    reply(id, undefined, message);
    postError(message);
}

self.addEventListener('error', function (e) {
    failInit('DrawingWeb WASM failed to initialize: ' +
        (e && e.error ? getErrorMessage(e.error) : (e && e.message ? e.message : String(e))));
});

self.addEventListener('unhandledrejection', function (e) {
    failInit('DrawingWeb WASM failed to initialize: ' + getErrorMessage(e && e.reason));
});

function initWorker(offscreenCanvas, drawingWebJsUrl, notationJsUrl, id, env) {
    workerCanvas = offscreenCanvas;
    pendingInitId = id;
    initSettled = false;
    warnIfIncomplete(env);
    postStatus('loading', 'Loading DrawingWeb WASM...');

    const wasmBaseUrl = drawingWebJsUrl.substring(0, drawingWebJsUrl.lastIndexOf('/') + 1);
    self.Module = buildModule(offscreenCanvas, wasmBaseUrl);

    try {
        self.window = self;
        self.location = self.location || {hostname: 'localhost', origin: 'localhost'};
        self.navigator = self.navigator || {};
        restoreNavigator(env);
        installDomShims(offscreenCanvas, env);

        importScripts(drawingWebJsUrl);
        try {
            importScripts(notationJsUrl || wasmBaseUrl + 'notation.js');
        } catch (notationErr) {
            failInit('Failed to load notation.js: ' + getErrorMessage(notationErr));
        }
    } catch (err) {
        failInit('Failed to load DrawingWeb.js: ' + getErrorMessage(err));
    }
}

// Supplied by the host page; without it the module initializes in a reduced
// mode that is otherwise invisible until an operation quietly does nothing
function warnIfIncomplete(env) {
    if (env && env.canvas && env.navigator) return;
    console.warn('[DrawingWeb Worker] Incomplete initialization data from the host page' +
        ' (DW-INIT-' + ((env && env.canvas ? 0 : 1) + (env && env.navigator ? 0 : 2)) + ').' +
        ' Some operations will be unavailable. Deploy DrawingWebWorker.js and' +
        ' DrawingWeb.js from the same DrawingWeb release; if this persists,' +
        ' contact support quoting the code.');
}

/** The Emscripten `Module` configuration object that DrawingWeb.js reads when it loads. */
function buildModule(offscreenCanvas, wasmBaseUrl) {
    return {
        canvas: offscreenCanvas,
        FS: {},
        arguments: [],
        preRun: [],
        postRun: [function () {
            app = new self.Module.App();
            completeInit();
        }],
        onAbort: function (what) {
            failInit('DrawingWeb WASM aborted: ' + what);
        },
        print: function (text) {
            console.log('[DrawingWeb Worker]', text);
        },
        printErr: function (text) {
            console.error('[DrawingWeb Worker]', text);
        },
        locateFile: function (path) {
            return wasmBaseUrl + path;
        },
    };
}
