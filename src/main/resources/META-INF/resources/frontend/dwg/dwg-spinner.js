const DEGREES_PER_SECOND = 450;

/**
 * "Loading" indicator: a rotating ring over a frosted-glass box, centered in its parent.
 * `show()` / `hide()` calls are counted, so overlapping loads keep it visible until the last one ends.
 */
export class LoadingSpinner {
    constructor() {
        this._count = 0;
        this._angle = 0;
        this._lastTime = null;
        this._raf = null;
        this._ring = null;
        this.element = this._build();
    }

    show() {
        this._count++;
        this._update();
    }

    hide() {
        this._count = Math.max(0, this._count - 1);
        this._update();
    }

    /** Stops the animation (used when the layer is removed). */
    dispose() {
        this._count = 0;
        this._update();
    }

    _build() {
        const overlay = document.createElement("div");
        overlay.className = "leaflet-dwg-spinner";
        overlay.setAttribute("role", "status");
        overlay.setAttribute("aria-label", "Loading");
        Object.assign(overlay.style, {
            position: "absolute",
            inset: "0",
            display: "none",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: "none",
            zIndex: "10",
        });

        const glassBox = document.createElement("div");
        glassBox.className = "leaflet-dwg-spinner-glass";
        Object.assign(glassBox.style, {
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: "56px",
            height: "56px",
            borderRadius: "14px",
            backgroundColor: "rgba(255, 255, 255, 0.25)",
            backdropFilter: "blur(8px)",
            WebkitBackdropFilter: "blur(8px)",
            border: "1px solid rgba(255, 255, 255, 0.55)",
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.12)",
        });
        overlay.appendChild(glassBox);

        const ring = document.createElement("div");
        ring.className = "leaflet-dwg-spinner-ring";
        Object.assign(ring.style, {
            width: "28px",
            height: "28px",
            border: "3px solid rgba(200, 200, 200, 0.8)",
            borderTopColor: "#0081ff",
            borderRadius: "50%",
            transform: "rotate(0deg)",
            willChange: "transform",
        });
        glassBox.appendChild(ring);

        this._ring = ring;
        return overlay;
    }

    _update() {
        const active = this._count > 0;
        this.element.style.display = active ? "flex" : "none";
        if (active) {
            this._startLoop();
        } else {
            this._stopLoop();
        }
    }

    /** Rotates the ring on every animation frame while something is loading. */
    _startLoop() {
        if (this._raf !== null) return;
        this._lastTime = performance.now();

        const step = (now) => {
            const dt = (now - (this._lastTime || now)) / 1000;
            this._lastTime = now;
            this._angle = (this._angle + dt * DEGREES_PER_SECOND) % 360;
            this._ring.style.transform = `rotate(${this._angle}deg)`;
            this._raf = requestAnimationFrame(step);
        };
        this._raf = requestAnimationFrame(step);
    }

    _stopLoop() {
        if (this._raf !== null) {
            cancelAnimationFrame(this._raf);
            this._raf = null;
        }
        this._lastTime = null;
    }
}
