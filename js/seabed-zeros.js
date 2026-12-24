// Positive ordinates of the critical-line zeros in the supported box.
// The negative ordinates follow by conjugation. The tests check both signs.
const ordinates = [
    14.134725141734695, 21.022039638771556, 25.01085758014569, 30.424876125859512,
    32.93506158773919, 37.58617815882567, 40.9187190121475, 43.327073280915,
    48.00515088116716, 49.7738324776723, 52.97032147771446, 56.44624769706339,
    59.34704400260235, 60.83177852460981, 65.11254404808162, 67.07981052949417,
    69.54640171117398, 72.0671576744819, 75.70469069908393, 77.1448400688748,
    79.33737502024937, 82.91038085408603, 84.73549298051705, 87.42527461312523,
    88.80911120763446, 92.49189927055848, 94.65134404051989, 95.87063422824531,
    98.83119421819369
];

// Collect trivial zeros and both signs of each catalogued critical-line zero inside the grid.
export function zerosInBounds({ reMin, reMax, imMin, imMax }) {
    const zeros = [];
    // Include zeros exactly on a boundary and retain their original numbering.
    function add(re, im, number, trivial) {
        if (re >= reMin && re <= reMax && im >= imMin && im <= imMax)
            zeros.push({ re, im, number, trivial, magnitude: 0 });
    }
    for (let n = 1; -2 * n >= reMin; n++) add(-2 * n, 0, n, true);
    ordinates.forEach((im, i) => {
        add(0.5, im, i + 1, false);
        add(0.5, -im, i + 1, false);
    });
    return zeros;
}

// Work in the same precision as the GPU. A zero can coincide with a sample
// or lie on a common edge even when its double-precision ordinate differs.
export function tileZeros(xs, ys, zeros) {
    const byIndex = new Map();
    const extra = [];
    for (const zero of zeros) {
        const x = Math.fround(zero.re), y = Math.fround(zero.im);
        if (x < xs[0] || x > xs.at(-1) || y < ys[0] || y > ys.at(-1)) continue;
        const col = xs.indexOf(x), row = ys.indexOf(y);
        if (col >= 0 && row >= 0) {
            byIndex.set(row * xs.length + col, zero);
        } else {
            byIndex.set(xs.length * ys.length + extra.length, zero);
            extra.push(zero);
        }
    }
    return { byIndex, extra };
}

// Split every triangle touching the new point, including the triangle
// across a shared edge. Keep the original winding and omit zero-area faces.
function splitFaces(faces, position, p) {
    // Recover real and imaginary coordinates from the horizontal X and negative Z axes.
    const x = i => position.getX(i), y = i => -position.getZ(i);
    // Twice the signed area is negative to the right of a directed edge and zero on its line.
    const area = (a, b, c) => (x(b) - x(a)) * (y(c) - y(a)) - (y(b) - y(a)) * (x(c) - x(a));
    for (let i = faces.length - 3; i >= 0; i -= 3) {
        const a = faces[i], b = faces[i + 1], c = faces[i + 2];
        const ab = area(a, b, p), bc = area(b, c, p), ca = area(c, a, p);
        if (ab < 0 || bc < 0 || ca < 0) continue;
        faces.splice(i, 3);
        if (ab > 0) faces.push(a, b, p);
        if (bc > 0) faces.push(b, c, p);
        if (ca > 0) faces.push(c, a, p);
    }
}

export function insertZeros(indices, position, first) {
    if (first === position.count) return indices;
    const faces = Array.from(indices);
    for (let p = first; p < position.count; p++) splitFaces(faces, position, p);
    return new Uint16Array(faces);
}
