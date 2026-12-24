import test from 'node:test';
import assert from 'node:assert/strict';
import { constant, expression } from '../js/expression.js';
import { FunctionRun } from '../js/function-run.js';

test('formula grammar supports named constants, implicit products and signed powers', () => {
    assert.equal(constant('2pi'), 2 * Math.PI);
    assert.equal(constant('τ + tau - 2π'), 2 * Math.PI);
    assert.equal(constant('phi - φ + e'), Math.E);
    assert.equal(constant('gamma'), 0.5772156649015329);
    assert.equal(constant('-2^2 + 2^-2'), -3.75);
    assert.equal(constant('2^3^2'), 512);
    assert.equal(constant('ln(exp(1)) + log10(100) + .5 + 1e-3'), 3.501);
    assert.equal(expression('2x(x+1) + 3(x-2)', 'x')(2), 12);
    assert.equal(expression('sin(2pi*x) + sqrt(abs(-4))', 'x')(0.25), 3);
    assert.equal(expression('cos(y)+tan(y)+floor(1.4)+ceil(0.2)', 'y')(0), 3);
});

test('invalid formulas cannot access JS or refer to unbound inputs', () => {
    for (const text of ['', 'x+', 'y', '2..3', '1 2', 'sin x', '(x', 'x)', 'constructor(1)', 'Math.sin(x)', 'x=3', 'x;alert(1)'])
        assert.throws(() => expression(text, 'x'), Error, text);
    for (const text of ['x', '1/0', 'sqrt(-1)']) assert.throws(() => constant(text));
});

const defaults = { variable: 'x', evaluate: () => 0.5, start: 0, end: 20, step: 1, speed: 10, levels: 20 };

test('Mirror evaluates both inputs at the same progress, with a nonzero start and partial final step', () => {
    const run = new FunctionRun({ ...defaults, mirror: true, start: 2, end: 7, step: 2, evaluate: x => x * x });
    assert.equal(run.position, 2);
    assert.equal(run.mirror.position, 2);
    run.play(0);
    run.tick(100);
    assert.equal(run.position, 4);
    assert.ok(Math.abs(run.mirror.position + 1.6) < 1e-12);
    run.tick(300);
    assert.equal(run.playing, false);
    assert.equal(run.count, 4);
    assert.equal(run.mirror.count, 4);
    assert.deepEqual([...run.current.values.slice(0, 2)], [7, 49]);
    assert.deepEqual([...run.mirror.current.values.slice(0, 2)], [-7, 49]);
});

test('Mirror on the critical line descends and resumes with the main trace', () => {
    const run = new FunctionRun({ ...defaults, variable: 'y', mirror: true, end: -2 });
    run.play(0);
    run.tick(200);
    assert.deepEqual([...run.mirror.current.values.slice(0, 2)], [0.5, 2]);
    run.configure({ end: -3, step: 0.5, speed: 20 });
    run.play(300);
    run.tick(350);
    assert.equal(run.position, -2.5);
    assert.equal(run.mirror.position, 2.5);
    run.configure({ end: -1, step: 0.5, speed: 20 });
    assert.ok(!run.playing);
    assert.equal(run.mirror.position, 2.5);
});

test('live Mirror reconstructs the exact inputs through step and end changes without restarting', () => {
    const run = new FunctionRun({ ...defaults, start: 2, end: 6 });
    run.play(0);
    run.tick(200);
    run.configure({ end: 8, step: 2, speed: 10 });
    run.tick(300);
    const primary = run.current;
    const changed = { end: 8, step: 2, speed: 10 };
    run.configure({ ...changed, mirror: true });
    assert.deepEqual(Array.from({ length: 4 }, (_, i) => run.mirror.values[40 * i]), [2, 0, -2, -5]);
    assert.equal(run.current, primary);
    assert.equal(run.playing, true);
    run.configure({ ...changed, mirror: false });
    assert.equal(run.mirror, null);
    run.tick(400);
    run.configure({ ...changed, mirror: true });
    assert.equal(run.mirror.position, -8);
    assert.equal(run.position, 8);
    assert.equal(run.playing, false);
});

test('either trace can skip invalid samples and capacity is checked before enabling Mirror', () => {
    const run = new FunctionRun({ ...defaults, evaluate: x => Math.sqrt(-x), mirror: true });
    run.play(0);
    run.tick(100);
    assert.equal(run.current, null);
    assert.equal(run.mirror.count, 2);
    assert.deepEqual([...run.mirror.current.values.slice(0, 2)], [-1, 1]);
    const dense = new FunctionRun({ ...defaults, end: 200, step: 0.01 });
    assert.throws(() => dense.configure({ end: 200, step: 0.01, speed: 50, mirror: true }), /500,000/);
    assert.equal(dense.mirror, null);
    assert.equal(dense.count, 1);
});

test('step and speed changes keep old samples and End never reverses a running trace', () => {
    const run = new FunctionRun(defaults);
    run.play(0);
    run.tick(800);
    assert.equal(run.position, 8);
    const first = run.values.slice(0, 9 * 40);
    run.configure({ end: 5, step: 0.25, speed: 20 });
    run.tick(5000);
    assert.equal(run.position, 8);
    assert.ok(!run.playing);
    run.configure({ end: 12, step: 0.25, speed: 20 });
    assert.equal(run.remaining, 16);
    assert.ok(!run.playing);
    run.play(5000);
    run.tick(5100);
    assert.equal(run.position, 8.5);
    run.configure({ end: 11.1, step: 1, speed: 30 });
    run.tick(5200);
    assert.equal(run.position, 11.1);
    assert.equal(run.count, 14);
    assert.deepEqual(run.values.slice(0, 9 * 40), first);
    assert.equal(run.remaining, 0);
});

test('descending steps, paused time, invalid samples and poles do not interrupt later samples', () => {
    const run = new FunctionRun({ ...defaults, start: 2, end: -2, evaluate: expression('1/x', 'x') });
    run.play(0);
    run.tick(200);
    assert.equal(run.current, null);
    assert.equal(run.count, 2);
    run.playing = false;
    run.tick(9000);
    assert.equal(run.position, 0);
    run.play(9000);
    run.tick(9200);
    assert.equal(run.position, -2);
    assert.equal(run.processed, 5);
    assert.equal(run.count, 4);
    run.configure({ end: -1, step: 1, speed: 20 });
    assert.equal(run.remaining, 0);
    const pole = new FunctionRun({ ...defaults, end: 2, evaluate: () => 0 });
    pole.play(0);
    pole.tick(200);
    assert.equal(pole.lengths[1], 1);
    assert.equal(pole.count, 3);
});

test('critical line from 0 to 500 has no missing samples even on slow frames', () => {
    const run = new FunctionRun({ ...defaults, variable: 'y', end: 500, step: 0.05, speed: 1000 });
    run.play(0);
    while (run.playing) run.tick(500000);
    assert.equal(run.count, 10001);
    for (let i = 0; i < run.count; i++) {
        assert.equal(run.values[40 * i], 0.5);
        assert.equal(run.values[40 * i + 1], i * 0.05);
    }
});

test('capacity is checked before starting and before changing a run', () => {
    for (const values of [{ step: 0 }, { speed: -1 }, { end: 0 }, { end: 500, step: 0.01 }])
        assert.throws(() => new FunctionRun({ ...defaults, ...values }));
    const run = new FunctionRun({ ...defaults, step: 0.1, end: 0.3 });
    run.play(0);
    run.tick(300);
    assert.equal(run.count, 4);
    assert.throws(() => run.configure({ end: 1000, step: 0.001, speed: 10 }), /500,000/);
    assert.equal(run.position, 0.3);
    assert.equal(run.end, 0.3);
    assert.equal(run.step, 0.1);
});
