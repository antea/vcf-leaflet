/**
 * Page-side client of the DrawingWeb Web Worker (`vcf-dwg/engine/DrawingWebWorker.js`).
 *
 * The code that runs inside the worker (fonts, wipeouts, PDF, view sync...) lives in
 * `vcf-dwg/dwg-worker-ops.js`. The page loads it once with `loadWorkerOps` and then only
 * sends the NAME of an operation plus its arguments with `runInWorker`; no source code is
 * ever sent to the worker.
 *
 * Debugging tips:
 *  - The ops file is a plain, unminified script: it shows up with its real name in the
 *    worker's Sources. Tick "Disable cache" in DevTools to be sure you debug the latest copy.
 *  - Errors keep the name of the failed operation and the stack trace of the worker,
 *    so the first frame points to the exact line of `dwg-worker-ops.js`.
 *  - Messages printed by the worker itself (`[REPLACING FONT]`, ...) show in the worker's
 *    console: in Chrome pick it in the Console's context dropdown ("dwg-worker-ops.js" /
 *    "DrawingWebWorker.js") or open chrome://inspect/#workers.
 */

/** The engine needs Web Workers and OffscreenCanvas to render without blocking the page. */
export function isWorkerSupported() {
    return (
        typeof Worker !== "undefined" &&
        typeof HTMLCanvasElement !== "undefined" &&
        typeof HTMLCanvasElement.prototype.transferControlToOffscreen === "function"
    );
}

/**
 * Collects the page's navigator values. The worker has a narrower `navigator`,
 * so DrawingWebWorker.js restores these values before starting the engine.
 */
export function collectHostEnv() {
    const nav = {};
    for (const key of ["userAgent", "platform", "language", "productSub", "vendor", "appName"]) {
        if (["string", "boolean", "number"].includes(typeof navigator[key])) {
            nav[key] = navigator[key];
        }
    }
    return {canvas: "data:,", navigator: nav};
}

/**
 * Rebuilds an error replied by the worker. Failures of `run` arrive as
 * `{message, stack, operation}`; everything else as a plain string.
 * The worker stack is kept in `error.workerStack` and shown first in `error.stack`.
 */
function toError(replyError) {
    if (typeof replyError === "string") {
        return new Error(replyError);
    }
    const {message, stack, operation} = replyError;
    const error = new Error(operation ? `[${operation}] ${message}` : message);
    error.operation = operation;
    if (stack) {
        error.workerStack = stack;
        error.stack = `${error.name}: ${error.message}\n  -- worker stack --\n${stack}\n  -- page stack --\n${error.stack || ""}`;
    }
    return error;
}

/**
 * Starts the DrawingWeb worker, hands it the canvas and resolves with a small client:
 * `loadOps` / `run` return promises, `resize` is fire-and-forget,
 * `onStatus` / `onError` register listeners and `destroy` stops the worker.
 *
 * options: {jsUrl, workerUrl, notationJsUrl, env}
 */
export function createWorkerClient(canvas, {jsUrl, workerUrl, notationJsUrl, env}) {
    const worker = new Worker(workerUrl);
    const pending = new Map();
    const handlers = {};
    let idCounter = 0;

    // Sends a message to the worker and returns a promise settled by the matching "reply".
    function send(message, transfer = []) {
        const id = ++idCounter;
        return new Promise((resolve, reject) => {
            pending.set(id, {resolve, reject});
            try {
                worker.postMessage({...message, id}, transfer);
            } catch (err) {
                pending.delete(id);
                reject(err);
            }
        });
    }

    function rejectAll(err) {
        pending.forEach((request) => request.reject(err));
        pending.clear();
    }

    // Messages coming from the worker: replies to our requests, status updates and errors.
    worker.onmessage = ({data = {}}) => {
        if (data.type === "reply") {
            const request = pending.get(data.id);
            if (!request) return;
            pending.delete(data.id);
            if (data.error) {
                const error = toError(data.error);
                request.reject(error);
                handlers.error?.(error.message, error);
            } else {
                request.resolve(data.result);
            }
        } else if (data.type === "status") {
            handlers.status?.(data.status, data.detail);
        } else if (data.type === "error") {
            handlers.error?.(data.message);
        }
    };

    worker.onerror = (e) => {
        console.error("[DwgLayer] Worker error:", e.message);
        handlers.error?.(e.message);
        rejectAll(new Error(e.message || "Worker error"));
    };

    const client = {
        loadOps: (url) => send({type: "loadOps", data: {url}}),
        run: (name, params = []) => send({type: "run", data: {name, params}}),
        resize: (width, height) => worker.postMessage({type: "resize", data: {width, height}}),
        onStatus: (fn) => {
            handlers.status = fn;
            return client;
        },
        onError: (fn) => {
            handlers.error = fn;
            return client;
        },
        destroy: () => {
            try {
                worker.postMessage({type: "destroy"});
            } catch (_) {
                // the worker may already be gone; terminating it below is all that matters
            }
            worker.terminate();
            rejectAll(new Error("DwgLayer worker destroyed"));
        },
    };

    const offscreenCanvas = canvas.transferControlToOffscreen();
    return send(
        {type: "init", data: {canvas: offscreenCanvas, drawingWebJsUrl: jsUrl, notationJsUrl, env}},
        [offscreenCanvas]
    ).then(
        () => client,
        (err) => {
            client.destroy();
            throw err;
        }
    );
}
