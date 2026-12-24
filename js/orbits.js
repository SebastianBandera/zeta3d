import { evaluateZeta, Stop } from './zeta.js';

export const defaults = Object.freeze({
    reMin: -20, reMax: 20, imMin: -20, imMax: 20, step: 0.5, levels: 20
});

// Validate the grid and its memory limits before allocating space for all floors.
export function dimensions({ reMin, reMax, imMin, imMax, step, levels, criticalOnly }) {
    const bounds = [reMin, reMax, imMin, imMax];
    if (!bounds.every(value => Number.isFinite(value) && Math.abs(value) <= 100))
        throw new Error('Enter limits between −100 and 100.');
    if (reMin >= reMax || imMin >= imMax)
        throw new Error('Each minimum must be less than its maximum.');
    if (!(step >= 0.01 && step <= Math.min(reMax - reMin, imMax - imMin) + 1e-10))
        throw new Error('The grid step must be at least 0.01 and fit within both ranges.');
    if (!Number.isInteger(levels) || levels < 2 || levels > 20)
        throw new Error('Choose between 2 and 20 floors.');
    if (criticalOnly && (reMin > 0.5 || reMax < 0.5))
        throw new Error('The initial grid must include Re(s) = 0.5 to sample the critical line.');
    const cols = criticalOnly ? 1 : Math.floor((reMax - reMin) / step + 1e-9) + 1;
    const rows = Math.floor((imMax - imMin) / step + 1e-9) + 1;
    if (cols * rows > 40000 || cols * rows * levels > 500000)
        throw new Error('The grid is too dense. Increase the step, narrow the ranges or use fewer floors.');
    return { cols, rows, count: cols * rows };
}

// Off-grid numbers and grid samples use exactly the same iteration rules.
export function trace(x, y, levels, values = new Float64Array(2 * levels), offset = 0) {
    let delta, stop = Stop.COMPLETE;
    const start = offset;
    for (let floor = 0; floor < levels; floor++) {
        values[offset++] = x;
        values[offset++] = y;
        if (floor + 1 === levels) break;
        if (floor > 0 && x === 1 && y === 0) {
            stop = Stop.PRECISION;
            break;
        }
        const result = evaluateZeta(x, y, delta);
        stop = result.stop;
        if (stop !== Stop.COMPLETE) break;
        [x, y, delta] = result.value;
    }
    return { values: values.subarray(start, offset), stop };
}

// Store each starting point in a fixed block of complex pairs. Its length marks the valid prefix.
export function calculate(config, progress = () => {}) {
    const { rows, cols, count } = dimensions(config);
    const { reMin, imMin, step, levels, criticalOnly } = config;
    const values = new Float64Array(2 * levels * count);
    const lengths = new Uint8Array(count);
    const stops = new Uint8Array(count);
    // Remove binary rounding noise from samples such as −0.3 + 3 × 0.1.
    const sample = (min, i) => Math.round((min + i * step) * 1e10) / 1e10;
    for (let row = 0; row < rows; row++) {
        const y = sample(imMin, row);
        for (let col = 0; col < cols; col++) {
            const x = criticalOnly ? 0.5 : sample(reMin, col);
            const id = row * cols + col;
            const path = trace(x, y, levels, values, 2 * id * levels);
            lengths[id] = path.values.length / 2;
            stops[id] = path.stop;
        }
        if (row % 8 === 0) progress((row + 1) / rows);
    }
    return { config, count, rows, cols, values, lengths, stops };
}

// Count the visible prefix of each path without changing the sampled values.
export function filteredLengths(data, { filter, radius, partial }) {
    const { count, config: { levels }, values, lengths } = data;
    const visible = new Uint8Array(count);
    for (let id = 0; id < count; id++) {
        let length = lengths[id];
        if (filter) {
            for (let i = 0; i < length; i++) {
                const j = (id * levels + i) * 2;
                if (Math.hypot(values[j], values[j + 1]) > radius) {
                    length = i;
                    break;
                }
            }
            if (!partial && length < levels) length = 0;
        }
        visible[id] = length;
    }
    return visible;
}

// Normalize the logarithmic radius to the size of the starting grid.
export function scaleAt(r, extent, compressed) {
    if (!compressed) return 1;
    return (r ? Math.log1p(r) / r : 1) * extent / Math.log1p(extent);
}
