import { evaluateZeta } from './zeta.js';

// Refine one candidate for ζ(x + iy) = a + ib. Bound the work per pointer
// sample and accept a step only after evaluating ζ at the proposed value.
function refine(a, b, x, y) {
    const tolerance = 1e-11 * Math.max(1, Math.hypot(a, b));
    for (let i = 0; i < 16; i++) {
        if (!(Math.abs(x) <= 20 && Math.abs(y) <= 20)) return null;
        const { value } = evaluateZeta(x, y);
        if (!value) return null;
        const re = value[0] - a, im = value[1] - b;
        if (Math.hypot(re, im) <= tolerance) return [x, y];

        // Complex Newton step with a centered derivative along the real axis.
        const h = 1e-5;
        const left = evaluateZeta(x - h, y).value, right = evaluateZeta(x + h, y).value;
        if (!left || !right) return null;
        const u = (right[0] - left[0]) / (2 * h), v = (right[1] - left[1]) / (2 * h);
        const d = u * u + v * v;
        if (d < 1e-18) return null;
        x -= (re * u + im * v) / d;
        y -= (im * u - re * v) / d;
    }
    return null;
}

function preimage(a, b, prior) {
    // Follow the same branch during a drag when it still converges.
    if (prior) {
        const nearby = refine(a, b, prior[0], prior[1]);
        if (nearby) return nearby;
    }
    // Near the pole, ζ(s) is approximately 1/(s − 1) + Euler's constant.
    const r = a - 0.5772156649015329;
    const d = r * r + b * b;
    if (d > 0.1) {
        const nearPole = refine(a, b, 1 + r / d, -b / d);
        if (nearPole) return nearPole;
    }
    const sign = b < 0 ? -1 : 1;
    return refine(a, b, 0, 0) ?? refine(a, b, 0.5, sign * 9.5)
        ?? refine(a, b, 0.5, -sign * 9.5) ?? refine(a, b, 0.5, sign * 14);
}

// Only free selections above the base need an inferred prefix. Grid hits
// already contain their actual history, even when multiple paths overlap.
export function extendBelow(hit, previous) {
    if (!hit || hit.id !== undefined || !Number.isInteger(hit.floor) || hit.floor <= 0) return hit;
    const { floor, values } = hit;
    const path = new Float64Array(2 * floor + values.length);
    path.set(values, 2 * floor);
    let startFloor = floor;
    while (startFloor > 0) {
        const offset = 2 * startFloor;
        const priorIndex = startFloor - 1 - (previous?.startFloor ?? 0);
        const prior = previous?.floor === floor && priorIndex >= 0
            ? previous.values.subarray(2 * priorIndex, 2 * priorIndex + 2) : null;
        const lower = preimage(path[offset], path[offset + 1], prior);
        if (!lower) break;
        path.set(lower, offset - 2);
        startFloor--;
    }
    return { ...hit, values: path.subarray(2 * startFloor), startFloor };
}
