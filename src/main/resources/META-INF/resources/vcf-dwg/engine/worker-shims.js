// Browser features that DrawingWeb.js expects but that do not exist inside a Web Worker.
// Loaded by DrawingWebWorker.js (`importScripts('worker-shims.js')`, relative to the worker file).
// Defines the global functions `restoreNavigator(env)` and `installDomShims(offscreenCanvas, env)`.

// Restore the page's navigator values: WorkerNavigator exposes a narrower
// set, so anything the page saw but the worker does not is defined here.
// Assigning self.navigator itself is a no-op — it is a readonly accessor on
// WorkerGlobalScope.
function restoreNavigator(env) {
    if (!env || !env.navigator) return;
    try {
        const nav = self.navigator;
        for (const key in env.navigator) {
            if (!Object.prototype.hasOwnProperty.call(env.navigator, key)) continue;
            try {
                if (nav[key] !== env.navigator[key])
                    Object.defineProperty(nav, key, {value: env.navigator[key], configurable: true});
            } catch (propErr) { /* non-configurable on this engine — leave as is */
            }
        }
    } catch (err) {
        console.warn('[DrawingWeb Worker] Initialization data not applied (DW-INIT-7):', err);
    }
}

// A minimal `document` (and the canvases it creates) so the engine can start without a DOM.
function installDomShims(offscreenCanvas, env) {
    function makeFake2dContext() {
        return {
            textBaseline: '', textAlign: '', font: '', fillStyle: '',
            fillRect: function () {
            }, fillText: function () {
            },
            measureText: function () {
                return {width: 0};
            },
            getImageData: function () {
                return {data: new Uint8Array(4)};
            },
            drawImage: function () {
            }, save: function () {
            }, restore: function () {
            },
            scale: function () {
            }, translate: function () {
            }, clearRect: function () {
            },
        };
    }

    function makeFakeCanvas() {
        return {
            getContext: function (type) {
                return type === '2d' ? makeFake2dContext() : null;
            },
            toDataURL: function () {
                return (env && env.canvas) || '';
            },
            width: 300, height: 150, style: {},
        };
    }

    self.document = {
        cookie: '',
        createElement: function (tag) {
            if (tag === 'canvas') return makeFakeCanvas();
            return {
                style: {}, appendChild: function () {
                }, removeChild: function () {
                }
            };
        },
        getElementById: function (elementId) {
            return elementId === 'canvas' ? offscreenCanvas : null;
        },
        querySelector: function () {
            return offscreenCanvas;
        },
        querySelectorAll: function () {
            return [offscreenCanvas];
        },
        body: {
            appendChild: function () {
            }, removeChild: function () {
            }
        },
    };
}
