/**
 * Computes the {a, b, c, d} coefficients of the Leaflet simple-CRS transformation
 * (x' = a * x + b, y' = c * y + d) that fits a drawing of size `width` x `height`,
 * centered at (originX, originY), into a 1 x 1 square.
 */
export function computeCrsTransformation(originX, originY, width, height) {
    const perPixel = 1.0 / Math.max(height, width);
    const halfSpare = Math.abs(height - width) / 2.0;

    // Lower-left corner of the drawing.
    const x = originX - width / 2.0;
    const y = originY - height / 2.0;

    if (width > height) {
        return {a: perPixel, b: -x * perPixel, c: -perPixel, d: (y - halfSpare) * perPixel + 1.0};
    }
    return {a: perPixel, b: (halfSpare - x) * perPixel, c: -perPixel, d: y * perPixel + 1.0};
}
