import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateZeta, zeta, Stop } from '../js/zeta.js';
import { calculate, defaults, dimensions, filteredLengths, scaleAt, trace } from '../js/orbits.js';
import { extendBelow } from '../js/preimages.js';

// Compare complex values using absolute error near zero and relative error above unit magnitude.
function close(actual, [a, b], tolerance = 1e-12) {
    const [x, y] = actual;
    const error = Math.hypot(x - a, y - b) / Math.max(1, Math.hypot(a, b));
    assert.ok(error < tolerance, `Error ${error} at (${a}, ${b})`);
}

test('inferred steps map forward to the requested value without changing the original trace', () => {
    for (const floor of [1, 6, 19]) {
        let previous;
        for (const [x, y] of [[0, 0], [1, 0], [0.5, 0], [0.5, 14.13], [0.5001, 14.13], [-20, 20]]) {
            const hit = { ...trace(x, y, 20 - floor), floor, startFloor: floor };
            const result = extendBelow(hit, previous);
            assert.equal(result.startFloor, 0);
            assert.equal(result.stop, hit.stop);
            assert.deepEqual(result.values.subarray(2 * floor), hit.values);
            for (let i = 0; i < 2 * floor; i += 2) {
                const v = result.values;
                close(zeta(v[i], v[i + 1]), [v[i + 2], v[i + 3]], 1.01e-11);
            }
            previous = result;
        }
    }
});

test('recorded paths and base selections keep their known history', () => {
    for (const hit of [null, { id: 0, floor: 4 }, { ...trace(0, 0, 20), floor: 0 }])
        assert.equal(extendBelow(hit), hit);
    const unreachable = { floor: 1, values: Float64Array.of(1e30, 1e30) };
    const result = extendBelow(unreachable);
    assert.equal(result.startFloor, 1);
    assert.deepEqual(result.values, unreachable.values);
});

test('evaluation distinguishes a zero from a pole, underflow and an unsupported input', () => {
    assert.deepEqual(evaluateZeta(-2, 0), { value: [0, 0], stop: Stop.COMPLETE });
    assert.deepEqual(evaluateZeta(1, 0), { value: null, stop: Stop.POLE });
    assert.deepEqual(evaluateZeta(1, 1e-200), { value: null, stop: Stop.PRECISION });
    assert.deepEqual(evaluateZeta(1, 1025), { value: null, stop: Stop.LIMIT });
    assert.deepEqual(evaluateZeta(1, 0, 1e-12).value, zeta(1, 0, 1e-12));
});

test('real values, trivial zeros, the pole and precision near zero', () => {
    close(zeta(0, 0), [-0.5, 0]);
    close(zeta(-1, 0), [-1 / 12, 0]);
    close(zeta(-2, 0), [0, 0]);
    close(zeta(-20, 0), [0, 0]);
    close(zeta(2, 0), [Math.PI ** 2 / 6, 0]);
    close(zeta(4, 0), [Math.PI ** 4 / 90, 0]);
    close(zeta(-1e-18, 0), [-0.5, 0]);
    close(zeta(1, 1e-9), [0.5772156649015329, -1e9]);
    assert.equal(zeta(1, 0), Stop.POLE);
    assert.equal(zeta(0, 1e6), Stop.LIMIT);
});

test('conjugate symmetry and first nontrivial zero', () => {
    for (const x of [-10, -1, 0.5, 1, 17]) {
        const [a, b] = zeta(x, 12.3);
        close(zeta(x, -12.3), [a, -b]);
    }
    close(zeta(0.5, 14.134725141734695), [0, 0]);
});

// Independent mpmath 1.3.0 references at 60 decimal digits.
const reference = [
    [
        [-8,2.5],
        [0.06625911555166204,0.06565258294079614],
        [-0.5603212325415144,-0.06963649050594634],
        [-0.18587997475546814,0.02271019580074968],
        [-0.35811744347760466,-0.01427700220435012],
        [-0.2656306001086094,0.006554340450876428],
        [-0.31184000436163334,-0.003550473967361965],
        [-0.28784478345674397,0.0017691264829718136],
        [-0.30006651057651906,-0.0009203931285039922],
        [-0.29377883052746356,0.00046839865704666536]
    ],
    [
        [0.5,14],
        [0.02224114260999359,-0.10325812326645006],
        [-0.5096305803789076,0.09846147930513484],
        [-0.20161517930170095,-0.03478628221105971],
        [-0.3479788542881917,0.021211091055600245],
        [-0.27022440058969094,-0.009910651872102692],
        [-0.3093350290918695,0.005323475122512786],
        [-0.2890886915747169,-0.002664457914016893],
        [-0.2994182314020308,0.0013830729832101018],
        [-0.29410845092508003,-0.000704682262619699]
    ],
    [
        [2,0],
        [1.6449340668482264,0],
        [2.172632057285763,0],
        [1.508337851767236,0],
        [2.5801355894936915,0],
        [1.3122195491284403,0],
        [3.802342761077126,0],
        [1.097315134113201,0],
        [10.860149528636917,0],
        [1.000544885862138,0]
    ],
    [
        [-2.5,10],
        [4.263590288889194,1.4598166199175628],
        [1.0243511901759978,-0.05678752271872421],
        [6.957326797600453,14.870275934367342],
        [0.9944929390322413,0.006443087099716283],
        [-76.07932766363116,-89.68479183415043]
    ]
];

test('successive iterations agree with mpmath', () => {
    for (const path of reference) {
        let z = path[0];
        for (const expected of path.slice(1)) {
            z = zeta(...z);
            close(z, expected);
        }
    }
});

test('the rectangular grid has ten floors including the base', () => {
    assert.deepEqual(dimensions(defaults), { cols: 81, rows: 81, count: 6561 });
    const data = calculate({ ...defaults, levels: 10 });
    const values = data.values.slice(0);
    const visible = filteredLengths(data, { filter: true, radius: 30, partial: false });
    assert.equal(visible.filter(n => n === 10).length, 1500);
    const pole = 40 * 81 + 42;
    assert.equal(data.stops[pole], Stop.POLE);
    assert.equal(data.lengths[pole], 1);
    assert.equal(visible[pole], 0);
    const partial = filteredLengths(data, { filter: true, radius: 30, partial: true });
    assert.equal(partial[pole], 1);
    assert.equal(partial.filter(Boolean).length, 6561);
    assert.deepEqual(filteredLengths(data, { filter: false }), data.lengths);
    assert.deepEqual(data.values, values);
});

test('truncate at the first exit even if the path later returns', () => {
    const data = { count: 1, config: { levels: 4 }, lengths: [4], values: [0, 0, 3, 4, 6, 0, 1, 0] };
    assert.equal(filteredLengths(data, { filter: true, radius: 5, partial: true })[0], 2);
    assert.equal(filteredLengths(data, { filter: true, radius: 5 })[0], 0);
});

test('decimal bounds and density limits', () => {
    const config = { ...defaults, reMin: -0.3, reMax: 0.3, imMin: 0, imMax: 0.1, step: 0.1 };
    const result = calculate(config);
    assert.equal(result.count, 14);
    assert.equal(result.values[3 * defaults.levels * 2], 0);
    assert.throws(() => dimensions({ ...defaults, reMin: 20 }));
    assert.throws(() => dimensions({ ...defaults, step: 0.01 }));
    assert.throws(() => dimensions({ ...defaults, levels: 1 }));
});

test('radial scaling preserves the origin, reference radius and order', () => {
    assert.equal(scaleAt(100, 20, false), 1);
    assert.ok(Number.isFinite(scaleAt(0, 20, true)));
    close([scaleAt(20, 20, true), 0], [1, 0]);
    // Measure the displayed radius after compression with a reference radius of 20.
    const map = r => r * scaleAt(r, 20, true);
    assert.ok(map(0.5) > 0.5 && map(0.5) < map(20));
    assert.ok(map(200) > map(20) && map(200) < 200);
});

test('independent ranges sample every column and row from the lower bounds', () => {
    const config = { ...defaults, reMin: -1.25, reMax: 0, imMin: 3, imMax: 3.5 };
    const data = calculate(config);
    assert.equal(data.cols, 3);
    assert.equal(data.rows, 2);
    assert.equal(data.count, 6);
    const origins = [];
    for (let j = 0; j < data.values.length; j += 2 * config.levels)
        origins.push([data.values[j], data.values[j + 1]]);
    assert.deepEqual(origins, [
        [-1.25, 3], [-0.75, 3], [-0.25, 3],
        [-1.25, 3.5], [-0.75, 3.5], [-0.25, 3.5]
    ]);
});

test('critical line seeds have exact real part 0.5 regardless of step', () => {
    for (const step of [0.5, 1]) {
        const data = calculate({ ...defaults, criticalOnly: true, step });
        assert.equal(data.count, 40 / step + 1);
        for (let i = 0; i < data.count; i++) {
            const first = 2 * defaults.levels * i;
            assert.equal(data.values[first], 0.5);
            const y = data.values[first + 1];
            assert.equal(y, defaults.imMin + i * step);
            close(data.values.subarray(first + 2, first + 4), zeta(0.5, y));
        }
    }
    assert.throws(() => dimensions({ ...defaults, reMax: 0, criticalOnly: true }));
});

test('custom paths keep off-grid input and stop at the pole', () => {
    const path = trace(-1.25, 1.234, 10);
    assert.deepEqual([...path.values.slice(0, 2)], [-1.25, 1.234]);
    assert.equal(path.values.length, 20);
    assert.equal(path.stop, Stop.COMPLETE);
    const pole = trace(1, 0, 10);
    assert.equal(pole.stop, Stop.POLE);
    assert.equal(pole.values.length, 2);
    close(trace(2, 0, 2).values.subarray(2), [Math.PI ** 2 / 6, 0]);
});
