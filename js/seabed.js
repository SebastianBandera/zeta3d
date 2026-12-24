import { evaluateZeta } from './zeta.js';
import { zerosInBounds } from './seabed-zeros.js';

export const seabedDefaults = Object.freeze({
    reMin: -50, reMax: 20, imMin: -20, imMax: 100, step: 0.1
});

// Validate the sampling bounds and count grid samples before inserting any off-grid zeros.
export function seabedDimensions({ reMin, reMax, imMin, imMax, step }) {
    if (![reMin, reMax, imMin, imMax].every(v => Number.isFinite(v) && Math.abs(v) <= 100))
        throw new Error('Enter limits between −100 and 100.');
    if (reMin >= reMax || imMin >= imMax)
        throw new Error('Each minimum must be less than its maximum.');
    if (!(step >= 0.01 && step <= Math.min(reMax - reMin, imMax - imMin) + 1e-10))
        throw new Error('Use a step of at least 0.01 that fits both ranges.');
    let cols = Math.floor((reMax - reMin) / step + 1e-9) + 1;
    let rows = Math.floor((imMax - imMin) / step + 1e-9) + 1;
    // Close a partial last cell if a known zero would otherwise be outside the mesh.
    const zeros = zerosInBounds({ reMin, reMax, imMin, imMax });
    if (zeros.some(z => z.re > coordinate(reMin, cols - 1, step))) cols++;
    if (zeros.some(z => z.im > coordinate(imMin, rows - 1, step))) rows++;
    const count = rows * cols;
    if (count > 4004001)
        throw new Error('Over 4,004,001 samples. Increase the step or narrow the ranges.');
    return { cols, rows, count };
}

// Derive each coordinate from its index to avoid cumulative drift and cap a partial last step.
export function coordinate(min, i, step, max = Infinity) {
    return Math.min(max, Math.round((min + i * step) * 1e10) / 1e10);
}

// Convert a magnitude to visible depth while preserving the original value for inspection.
export function depth(magnitude, factor, limit) {
    return Math.min(magnitude * factor, limit);
}

// Center the first tile on the sample closest to zero, including on offset grids.
function intervals(min, step, size) {
    const center = Math.max(0, Math.min(size - 1, Math.round(-min / step)));
    const result = [];
    for (let start = (center - 16) % 32 - 32; start < size - 1; start += 32) {
        const a = Math.max(start, 0), b = Math.min(start + 32, size - 1);
        if (a < b) result.push({ a, b, distance: Math.max(a - center, center - b, 0) });
    }
    return result;
}

function tiles({ reMin, imMin, step }, cols, rows) {
    const xs = intervals(reMin, step, cols), ys = intervals(imMin, step, rows);
    const result = [];
    for (const x of xs) {
        for (const y of ys) {
            result.push({
                col: x.a, row: y.a, width: x.b - x.a + 1, height: y.b - y.a + 1,
                distance: x.distance ** 2 + y.distance ** 2
            });
        }
    }
    return result.sort((a, b) => a.distance - b.distance);
}

function cacheSample(cache, id, re, im) {
    const { value } = evaluateZeta(re, im);
    const magnitude = value ? Math.hypot(value[0], value[1]) : Number.NaN;
    cache.magnitudes[id] = magnitude;
    if (!magnitude || !Number.isFinite(magnitude)) return;

    // Normalize before depth clipping. Positive favors Re, negative favors Im.
    // The largest signed difference for a unit vector is sqrt(2).
    const [a, b] = value;
    cache.balance[2 * id] = Math.round(32767 * ((Math.abs(a) - Math.abs(b)) / magnitude));
    cache.balance[2 * id + 1] = Math.round(32767 * ((a - b) / magnitude) / Math.SQRT2);
}

function tileSamples(config, tile, grid, cache) {
    const { col, row, width, height } = tile;
    const { cols, rows } = grid;
    const { reMin, imMin, step } = config;
    const values = new Float64Array((width + 2) * (height + 2)).fill(Number.NaN);
    const balance = new Int16Array(2 * width * height);
    const lastRow = Math.min(row + height, rows - 1);
    const lastCol = Math.min(col + width, cols - 1);
    for (let j = Math.max(0, row - 1); j <= lastRow; j++) {
        const im = coordinate(imMin, j, step, config.imMax);
        for (let i = Math.max(0, col - 1); i <= lastCol; i++) {
            const id = j * cols + i;
            if (cache.magnitudes[id] === -1)
                cacheSample(cache, id, coordinate(reMin, i, step, config.reMax), im);
            values[(j - row + 1) * (width + 2) + i - col + 1] = cache.magnitudes[id];
        }
    }
    // Only heights need the extra border for normals.
    for (let j = 0; j < height; j++) {
        const start = 2 * ((row + j) * cols + col);
        balance.set(cache.balance.subarray(start, start + 2 * width), 2 * j * width);
    }
    return { values, balance };
}

// Yield tiles from the center outward so the worker can send each one as soon as it is ready.
export function* sampleSeabed(config) {
    const grid = seabedDimensions(config);
    // Cache each evaluation once. A one-sample border gives adjacent tiles
    // identical slopes even while the next tile is still being calculated.
    const cache = {
        magnitudes: new Float64Array(grid.count).fill(-1),
        balance: new Int16Array(2 * grid.count)
    };
    for (const tile of tiles(config, grid.cols, grid.rows)) {
        const { col, row, width, height } = tile;
        const { values, balance } = tileSamples(config, tile, grid, cache);
        // Count shared edges only once, independently of delivery order.
        const samples = (width - Number(col > 0)) * (height - Number(row > 0));
        yield { col, row, width, height, samples, values, balance };
    }
}
