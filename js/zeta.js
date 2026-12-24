import { logGamma, multiply, polar } from './complex.js';

// B_(2k) / (2k)! in the Euler–Maclaurin formula (DLMF 25.2.9).
const coefficients = [
    1 / 12, -1 / 720, 1 / 30240, -1 / 1209600, 1 / 47900160,
    -691 / 1307674368000, 1 / 74724249600, -3617 / 10670622842880000,
    43867 / 5109094217170944000, -174611 / 802857662698291200000,
    // Round the two rational coefficients directly to binary64. Converting
    // their large denominators to Number before division loses precision.
    5.5090028283602295e-18, -1.3954464685812522e-19
];
const logN = Float64Array.from({ length: 530 }, (_, i) => Math.log(i));

// Compute ζ(s) − 1 without subtracting nearly equal numbers for large Re(s).
function tail(x, y) {
    const n = 16 + Math.ceil(Math.abs(y) * 0.4);
    const ln = logN[n];
    const d = (x - 1) ** 2 + y * y;
    let a = n * (x - 1) / d + 0.5, b = -n * y / d;
    let u = x / n, v = y / n;
    for (let k = 0; k < coefficients.length; k++) {
        const c = coefficients[k];
        a += c * u;
        b += c * v;
        const p = x + 2 * k + 1;
        const f = (p * (p + 1) - y * y) / (n * n);
        const g = y * (2 * p + 1) / (n * n);
        const next = u * f - v * g;
        v = v * f + u * g;
        u = next;
    }
    const r = Math.exp(-x * ln), cos = Math.cos(y * ln), sin = Math.sin(y * ln);
    let re = r * (a * cos + b * sin), im = r * (b * cos - a * sin);
    for (let k = n - 1; k >= 2; k--) {
        const amplitude = Math.exp(-x * logN[k]);
        re += amplitude * Math.cos(y * logN[k]);
        im -= amplitude * Math.sin(y * logN[k]);
    }
    return [re, im];
}

// ζ(s) = 2 (2π)^(s−1) sin(πs/2) Γ(1−s) ζ(1−s).
// Combine logarithms to avoid overflow from individually evaluating
// factors with opposing exponential growth.
function reflect(x, y) {
    const [a, b] = tail(1 - x, -y);
    const [lg, phase] = logGamma(1 - x, -y);
    const k = Math.round(x / 2);
    const t = (x - 2 * k) * (Math.PI / 2);
    const h = Math.abs(y) * (Math.PI / 2);
    const sign = k % 2 ? -1 : 1;
    const u = sign * Math.sin(t) * (1 + Math.exp(-2 * h));
    const v = sign * Math.sign(y) * Math.cos(t) * -Math.expm1(-2 * h);
    const logTau = Math.log(2 * Math.PI);
    const factor = polar(Math.exp((x - 1) * logTau + lg + h), y * logTau + phase);
    const result = multiply(factor, multiply([u, v], [1 + a, b]));
    if (y === 0) result[1] = 0;
    return result;
}

export const Stop = Object.freeze({ COMPLETE: 0, POLE: 1, LIMIT: 2, PRECISION: 3 });

// Limit inputs to the range supported by the series and reflection calculations.
export function supported(x, y) {
    return x >= -160 && x <= 1024 && Math.abs(y) <= 1024;
}

// The third component preserves extra precision in Re(ζ(s) − 1)
// when available. It is only used for the next iteration.
export function evaluateZeta(x, y, delta = x - 1) {
    if (!supported(x, y)) return { value: null, stop: Stop.LIMIT };
    if (x === 1 && y === 0 && delta === 0) return { value: null, stop: Stop.POLE };
    let result;
    if (x === 0 && y === 0) {
        result = [-0.5, 0];
    } else if (x < 0 && x % 2 === 0 && y === 0) {
        result = [0, 0];
    } else if (Math.hypot(delta, y) < 1e-6) {
        // Laurent series at the pole. The quadratic approximation has error O(|s−1|³).
        const d = delta * delta + y * y;
        if (!d) return { value: null, stop: Stop.PRECISION };
        result = [
            delta / d + 0.5772156649015329 + 0.07281584548367673 * delta - 0.00484518159643616 * (delta * delta - y * y),
            -y / d + 0.07281584548367673 * y - 0.00969036319287232 * delta * y
        ];
    } else if (x < 0 && Math.hypot(x, y) > 0.01) {
        // Near zero, reflection could round 1 − s to the pole.
        result = reflect(x, y);
    } else {
        const [a, b] = tail(x, y);
        result = [1 + a, b, a];
    }
    if (!Number.isFinite(result[0]) || !Number.isFinite(result[1])) return { value: null, stop: Stop.LIMIT };
    return { value: result, stop: Stop.COMPLETE };
}

// Preserve the original module API for callers that expect a pair or a stop code.
export function zeta(x, y, delta) {
    const { value, stop } = evaluateZeta(x, y, delta);
    return value ?? stop;
}
