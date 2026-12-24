import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { FunctionRun } from '../js/function-run.js';

// Reuse the site's Three.js import map with Node's native event targets.
const three = new URL('../vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
    resolve(name, context, next) {
        return name === 'three' ? { url: three, shortCircuit: true } : next(name, context);
    }
});
const { PerspectiveCamera, Vector3 } = await import('three');
const { cameraControls, floorDrag } = await import('../js/controls.js');
const { trajectories, floorPoint, imaginaryScale } = await import('../js/trajectories.js');
const { calculate, defaults, scaleAt, trace } = await import('../js/orbits.js');
hooks.deregister();

test.beforeEach(() => {
    globalThis.window = new EventTarget();
    globalThis.document = new EventTarget();
});
globalThis.WheelEvent = { DOM_DELTA_LINE: 1, DOM_DELTA_PAGE: 2 };

// Exercise the real camera controls with a simulated canvas and no WebGL renderer.
function setup() {
    const camera = new PerspectiveCamera(30, 1.5, 0.01, 1e6);
    const canvas = Object.assign(new EventTarget(), {
        clientHeight: 800, style: {}, getRootNode: () => document,
        setPointerCapture() {}, releasePointerCapture() {}
    });
    const { orbit, frame, navigate, isolateFloor, snapshot } = cameraControls(camera, canvas, () => {}, () => {});
    // Return the dispatch result so tests can check whether the control canceled the event.
    const emit = (name, fields) => canvas.dispatchEvent(Object.assign(new Event(name, { cancelable: true }), fields));
    // Simulate wheel input in pixels, lines or pages with optional modifier keys.
    const wheel = (deltaY, deltaMode = 0, options = {}) => emit('wheel', { deltaY, deltaMode, ...options });
    // Run the optional callback while the button is still down to test changes during a drag.
    const drag = (button, shiftKey = false, duringDrag = () => {}) => {
        const start = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button, shiftKey, clientX: 100, clientY: 100 };
        const end = { ...start, clientX: 150, clientY: 118 };
        emit('pointerdown', start);
        emit('pointermove', end);
        duringDrag();
        emit('pointerup', end);
    };
    // Capture an independent direction vector for comparisons after the camera moves.
    const direction = () => camera.getWorldDirection(new Vector3());
    return { camera, orbit, frame, wheel, drag, direction, navigate, isolateFloor, snapshot };
}

// Compare world-space vectors within the tolerance for camera calculations.
function close(a, b) {
    assert.ok(a.distanceTo(b) < 1e-9, `Expected ${a.toArray()} to equal ${b.toArray()}`);
}

test('seabed camera frames offset bounds and restores floor travel, orientation and isolation', () => {
    const { frame, camera, orbit, wheel, direction, snapshot, isolateFloor } = setup();
    frame('close', 20, 95);
    isolateFloor(10);
    wheel(-100);
    const original = [camera.position.clone(), orbit.target.clone(), direction()];
    const restore = snapshot();
    const bounds = { reMin: -10, reMax: 20, imMin: -20, imMax: 100 };
    frame('top', 60, 10, 5, 0, bounds);
    const center = new Vector3(5, -5, -40).project(camera);
    assert.ok(Math.abs(center.x) < 1e-6 && Math.abs(center.y) < 1e-4);
    assert.ok(new Vector3(5, -5, -41).project(camera).y > center.y);
    wheel(200);
    restore();
    close(camera.position, original[0]);
    close(orbit.target, original[1]);
    close(direction(), original[2]);
    isolateFloor(null);
    assert.ok(Math.abs(orbit.target.y - 1.9226) < 1e-8);
});

test('extending either imaginary bound only stretches that outer color transition', () => {
    const normal = imaginaryScale(defaults);
    const upper = imaginaryScale({ imMin: -20, imMax: 100 });
    const lower = imaginaryScale({ imMin: -100, imMax: 20 });
    assert.deepEqual([-20, -10, 0, 10, 20].map(im => normal.colorAt(im).getHexString()),
        ['ff78d0', 'ba82ff', '778fff', '36caff', '41ffcc']);
    for (let im = -20; im <= 20; im += 0.5) {
        if (im <= 10) assert.ok(upper.colorAt(im).equals(normal.colorAt(im)));
        if (im >= -10) assert.ok(lower.colorAt(im).equals(normal.colorAt(im)));
    }
    assert.ok(upper.colorAt(55).equals(normal.colorAt(15)));
    assert.ok(lower.colorAt(-55).equals(normal.colorAt(-15)));
    assert.ok(upper.colorAt(100).equals(normal.colorAt(20)));
    assert.ok(lower.colorAt(-100).equals(normal.colorAt(-20)));
    assert.equal(upper.middle, 0);
    assert.equal(upper.middlePosition, 100 / 6 + '%');
    assert.match(upper.gradient, /#36caff 25%, #41ffcc 100%$/);
    assert.equal(imaginaryScale({ imMin: 0, imMax: 10 }).gradient, '#778fff 0%, #36caff 100%');
    assert.equal(imaginaryScale({ imMin: -10, imMax: 0 }).gradient, '#ba82ff 0%, #778fff 100%');
});

test('points and connectors retain the same initial color through all floors on asymmetric grids', () => {
    function sampleColors(imMax) {
        const data = calculate({ ...defaults, imMax, reMin: 2, reMax: 3, step: 1, levels: 3 });
        const paths = trajectories(data, {}, 100);
        const [lines, dots] = paths.group.children;
        assert.equal(lines.geometry.attributes.color, dots.geometry.attributes.color);
        return im => {
            const first = (im + 20) * data.cols * data.config.levels;
            return lines.geometry.attributes.color.array.slice(3 * first, 3 * (first + data.config.levels));
        };
    }
    const original = sampleColors(20), extended = sampleColors(100);
    for (const im of [-20, -15, -10, -1, 0, 1, 5, 10]) assert.deepEqual(extended(im), original(im));
    assert.deepEqual(extended(55), original(15));
    assert.deepEqual(extended(100), original(20));
});

test('Ctrl locks a complex axis in both directions on a tilted floor in either scale', t => {
    let frame;
    globalThis.requestAnimationFrame = fn => { frame = fn; return 1; };
    globalThis.cancelAnimationFrame = () => { frame = null; };
    t.after(() => {
        delete globalThis.requestAnimationFrame;
        delete globalThis.cancelAnimationFrame;
    });
    const canvas = Object.assign(new EventTarget(), {
        style: {}, getBoundingClientRect: () => ({ left: 20, top: 60 }),
        setPointerCapture() {}, hasPointerCapture: () => false
    });
    const { camera, frame: frameView, wheel } = setup();
    frameView('close', 20, 95, 5, 6);
    wheel(2100); // Keep both signs of Im on screen even in compressed mode.
    const data = calculate({ ...defaults, step: 5 });
    const opts = { topFloor: 19, spacing: 5, points: true, pointMode: true, priorityFloor: 6 };
    const paths = trajectories(data, opts, 20);
    const samples = [];
    floorDrag(canvas, (x, y, phase, lock) => {
        if (phase === 'end') return;
        const hit = paths.sampleFloor(x, y, { camera, width: 1200, height: 800 }, opts, false, lock);
        if (!hit) return null;
        samples.push(Array.from(hit.values.slice(0, 2)));
        return hit.point;
    });
    // Add the canvas offset to simulate pointer events in browser client coordinates.
    const pointer = (type, x, y, ctrlKey = false) => canvas.dispatchEvent(Object.assign(new Event(type), {
        pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', ctrlKey, clientX: x + 20, clientY: y + 60
    }));
    const ctrl = () => window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Control' }));
    // Project a complex input onto the test floor at an elevation of 30.
    const at = (a, b) => screen(camera, a, b, opts.compressed, 30);
    for (const compressed of [false, true]) {
        opts.compressed = compressed;
        for (const sign of [-1, 1]) {
            for (const real of [true, false]) {
                // Swap the moving and fixed components to reuse the same drag cases for both axes.
                const axis = (along, across) => real ? [along, across] : [across, along];
                // Convert the axis-relative drag coordinates to canvas pixels.
                const xy = (along, across) => at(...axis(along, across));
                pointer('pointerdown', ...xy(0.1, -0.25));
                pointer('pointermove', ...xy(-0.25, -0.25));
                ctrl();
                const [x, y] = xy(-0.25, -0.25);
                pointer('pointermove', x + 1, y - 2);
                assert.deepEqual(samples.at(-1), [-0.25, -0.25]);
                // The first deliberate movement chooses the axis even within one frame.
                pointer('pointermove', ...xy(-0.25 + sign * 0.1, -0.22));
                pointer('pointermove', ...xy(-0.25 + sign * 0.1875, -0.6));
                frame();
                assert.deepEqual(samples.at(-1), axis(-0.25 + sign * 0.1875, 0));
                pointer('pointerup', ...xy(-0.25 - sign * 0.125, -0.15));
                assert.deepEqual(samples.at(-1), axis(-0.25 - sign * 0.125, 0));
                assert.equal(canvas.style.cursor, '');
            }
        }
    }
    pointer('pointerdown', ...at(-0.25, -0.25), true);
    pointer('pointermove', ...at(-0.1, -0.2));
    assert.deepEqual(samples.at(-1), [-0.1, 0]);
    ctrl();
    pointer('pointerup', ...at(0.2, -0.3));
    assert.deepEqual(samples.at(-1), [0.2, -0.3]);
});

test('Ctrl snaps only the fixed coordinate from the initial point and keeps the other continuous', () => {
    const { camera, frame } = setup();
    frame('top', 20, 0);
    const anchor = [0.480622651, -5.9991822531];
    for (const compressed of [false, true]) {
        // Round-trip a complex coordinate through the camera with an optional axis lock.
        const at = (re, im, lock) => floorPoint(...screen(camera, re, im, compressed),
            { camera, width: 1200, height: 800 }, 20, compressed, 0, lock);
        const horizontal = { anchor, axis: null };
        assert.deepEqual(at(0.8173, -5.91, horizontal), [0.8173, -6]);
        assert.deepEqual(at(-0.138, -4.2, horizontal), [-0.138, -6]);
        const vertical = { anchor, axis: null };
        assert.deepEqual(at(0.52, -5.6721, vertical), [0.5, -5.6721]);
        assert.deepEqual(at(-0.84, -6.078, vertical), [0.5, -6.078]);
        assert.deepEqual(at(-0.84, -6.078), [-0.84, -6.078]);
    }
});

test('manual traces and Ctrl cross grid bounds but respect the evaluator limits', () => {
    const { camera, frame } = setup();
    frame('top', 200, 0);
    const data = calculate({ ...defaults, step: 5 });
    for (const compressed of [false, true]) {
        const opts = { compressed, filter: true, radius: 1, pointMode: true, priorityFloor: 0, topFloor: 1, spacing: 5 };
        const paths = trajectories(data, opts, 20);
        // Sample a free drag outside the grid without snapping to a stored point.
        const at = (x, y, lock) => paths.sampleFloor(...screen(camera, x, y, compressed),
            { camera, width: 1200, height: 800 }, opts, false, lock);
        const start = at(0.48, 95);
        assert.ok(Math.abs(start.point[1] - 95) < 1e-7);
        const hit = at(0.52, 100, { anchor: start.point, axis: null });
        assert.equal(hit.point[0], 0.5);
        assert.ok(Math.abs(hit.point[1] - 100) < 1e-7);
        assert.equal(at(-161, 0), null);
        assert.equal(at(0, 1025), null);
    }
});

test('an axis lock starts at the exact snapped value even if the click was slightly off center', () => {
    const { camera, frame } = setup();
    frame('close', 20, 95);
    const data = calculate({ ...defaults, step: 5 });
    const opts = { topFloor: 19, spacing: 5, points: true, pointMode: true, pointFloor: 0, priorityFloor: 0 };
    const paths = trajectories(data, opts, 20);
    paths.update(opts, null);
    paths.group.updateMatrixWorld();
    const [x, y] = screen(camera, 0, 0);
    const start = paths.sampleFloor(x + 0.6, y - 0.7, { camera, width: 1200, height: 800 }, opts, true);
    assert.notEqual(start.id, undefined);
    const lock = { anchor: start.point, axis: null };
    const hit = paths.sampleFloor(...screen(camera, 0.4, -0.1), { camera, width: 1200, height: 800 }, opts, false, lock);
    assert.deepEqual(hit.point, [0.4, 0]);
});

// Dispatch a cancelable key event so tests can verify when navigation takes priority.
function keyEvent(type, key, options = {}) {
    return window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { key, ...options }));
}

test('Q goes backward and E forward by the same steps as the wheel, including Shift', () => {
    const { camera, orbit, frame, drag, wheel } = setup();
    frame('close', 20, 95);
    drag(2);
    const start = camera.position.clone(), target = orbit.target.clone();
    for (const shiftKey of [false, true]) {
        for (const [key, delta] of [['q', 100], ['e', -100]]) {
            wheel(delta, 0, { shiftKey });
            const expected = camera.position.clone();
            wheel(-delta, 0, { shiftKey });
            const letter = shiftKey ? key.toUpperCase() : key;
            assert.equal(keyEvent('keydown', letter, { shiftKey }), false);
            keyEvent('keydown', letter, { shiftKey, repeat: true });
            keyEvent('keyup', letter);
            close(camera.position, expected);
            close(orbit.target, target);
            wheel(-delta, 0, { shiftKey });
            close(camera.position, start);
        }
    }
});

test('held travel keys work with pan and stop on release or loss of focus', () => {
    const { camera, frame, navigate, direction } = setup();
    frame('front', 20, 95);
    const axis = direction();
    const time = performance.now() + 100;
    keyEvent('keydown', 'w');
    keyEvent('keydown', 'e');
    navigate(time);
    const before = camera.position.clone();
    navigate(time + 50);
    const delta = camera.position.clone().sub(before);
    assert.ok(delta.dot(axis) > 0 && delta.y > 0);
    keyEvent('keyup', 'w');
    keyEvent('keyup', 'e');
    const stopped = camera.position.clone();
    navigate(time + 100);
    close(camera.position, stopped);
    for (const modifier of ['ctrlKey', 'altKey', 'metaKey'])
        assert.ok(keyEvent('keydown', 'q', { [modifier]: true }));
    close(camera.position, stopped);
    keyEvent('keydown', 'q');
    const back = camera.position.clone();
    window.dispatchEvent(new Event('blur'));
    navigate(time + 150);
    close(camera.position, back);
});

test('fine wheel steps are reversible and Shift restores the longer stride', () => {
    const { camera, frame, wheel, direction } = setup();
    frame('front', 20, 95);
    const start = camera.position.clone(), axis = direction();
    wheel(-100);
    close(camera.position, start.clone().addScaledVector(axis, 95 / 150));
    wheel(100);
    close(camera.position, start);
    wheel(-100, 0, { shiftKey: true });
    close(camera.position, start.clone().addScaledVector(axis, 95 / 15));
    wheel(0, 0, { shiftKey: true, deltaX: 100 });
    close(camera.position, start);
});

test('wheel translates along the view axis through the center and back with a fixed projection', () => {
    const { camera, orbit, frame, wheel, direction } = setup();
    const projection = camera.projectionMatrix.clone();
    for (const view of ['close', 'perspective', 'front', 'side', 'top']) {
        frame(view, 20, 45);
        const start = camera.position.clone(), target = orbit.target.clone(), axis = direction();
        const step = new Vector3();
        assert.equal(wheel(-100), false);
        step.subVectors(camera.position, start);
        assert.ok(step.dot(axis) > 0);
        close(step.clone().normalize(), axis);
        wheel(-3, 1);
        close(camera.position, start.clone().addScaledVector(step, 2));
        wheel(-1, 2);
        close(camera.position, start.clone().addScaledVector(step, 5));
        wheel(-100000);
        assert.ok(camera.position.clone().sub(target).dot(axis) > 0);
        close(direction(), axis);
        close(orbit.target, target);
        assert.equal(camera.zoom, 1);
        assert.equal(camera.fov, 30);
        assert.ok(camera.projectionMatrix.equals(projection));
        wheel(100500);
        close(camera.position, start);
    }
});

test('right drag turns in place at every depth and the next wheel step follows the new heading', () => {
    const { camera, frame, wheel, drag, direction } = setup();
    let heading, stride;
    for (const delta of [0, -20000, -41500, -50000, 15000]) {
        frame('perspective', 20, 45);
        wheel(delta);
        const before = camera.position.clone(), initial = direction();
        drag(2);
        close(camera.position, before);
        assert.ok(initial.angleTo(direction()) > 0.01);
        heading ??= direction();
        close(direction(), heading);
        wheel(-100);
        stride ??= camera.position.distanceTo(before);
        close(camera.position, before.clone().addScaledVector(heading, stride));
    }
});

test('Shift drag and automatic orbit keep their pivot after wheel travel', () => {
    const { camera, orbit, frame, wheel, drag } = setup();
    frame('perspective', 20, 45);
    const pivot = orbit.target.clone();
    wheel(-30000);
    const radius = camera.position.distanceTo(pivot);
    const start = camera.position.clone();
    drag(0, true);
    assert.ok(camera.position.distanceTo(start) > 1);
    close(orbit.target, pivot);
    assert.ok(Math.abs(camera.position.distanceTo(pivot) - radius) < 1e-9);
    orbit.autoRotate = true;
    orbit.update(0.5);
    close(orbit.target, pivot);
    assert.ok(Math.abs(camera.position.distanceTo(pivot) - radius) < 1e-9);
});

test('reset restores the initial eye even while holding the right button', () => {
    const { camera, frame, wheel, drag, direction } = setup();
    const reset = () => frame('perspective', 20, 45);
    reset();
    const start = camera.position.clone(), axis = direction();
    wheel(-18000);
    drag(2, false, reset);
    close(camera.position, start);
    close(direction(), axis);
});

// Project a complex coordinate into the 1200 by 800 test viewport.
function screen(camera, re, im, compressed = false, elevation = 0) {
    const k = scaleAt(Math.hypot(re, im), 20, compressed);
    const point = new Vector3(re * k, elevation, -im * k).project(camera);
    return [(1 + point.x) * 600, (1 - point.y) * 400];
}

test('positive Im projects upward and positive Re rightward for rendered points and picking', () => {
    const { camera, frame, wheel } = setup();
    const data = calculate({ ...defaults, step: 1, levels: 2 });
    for (const view of ['top', 'close']) {
        frame(view, 20, 5);
        if (view === 'close') wheel(10000);
        const origin = new Vector3().project(camera);
        for (const compressed of [false, true]) {
            const opts = { topFloor: 0, pointFloor: 0, priorityFloor: 0, spacing: 5, points: true, pointMode: true, compressed };
            const paths = trajectories(data, opts, 20);
            paths.update(opts, null);
            paths.group.updateMatrixWorld();
            const position = paths.group.children[1].geometry.attributes.position;
            for (const re of [-1, 1]) {
                for (const im of [-1, 1]) {
                    const id = (20 + im) * data.cols + 20 + re;
                    const p = new Vector3().fromBufferAttribute(position, id * 2).project(camera);
                    assert.equal(Math.sign(p.x - origin.x), re);
                    assert.equal(Math.sign(p.y - origin.y), im);
                    const x = (1 + p.x) * 600, y = (1 - p.y) * 400;
                    assert.equal(paths.pick(x, y, 1, { camera, width: 1200, height: 800 }, opts).id, id);
                    const point = floorPoint(x, y, { camera, width: 1200, height: 800 }, 20, compressed, 0);
                    assert.ok(Math.hypot(point[0] - re, point[1] - im) < 1e-6);
                }
            }
        }
    }
});

test('close-up frames the base origin and first floor clusters in the reference view', () => {
    const { camera, frame } = setup();
    camera.aspect = 1571 / 809;
    camera.updateProjectionMatrix();
    frame('close', 20, 95);
    for (const [x, y, left, top] of [[0, 0, 770, 768], [0, 5, 763, 159], [1, 5, 969, 178]]) {
        const p = new Vector3(x, y, 0).project(camera);
        assert.ok(Math.abs((1 + p.x) * 1571 / 2 - left) < 1);
        assert.ok(Math.abs((1 - p.y) * 809 / 2 - top) < 1);
    }
});

test('focusing each floor keeps the same close-up and lets the pointer trace there', () => {
    const { camera, frame, direction } = setup();
    const data = calculate({ ...defaults, step: 5 });
    const opts = { topFloor: 19, spacing: 3.5, pointMode: true, points: true };
    const paths = trajectories(data, opts, 20);
    paths.update(opts, null);
    frame('close', 20, 19 * opts.spacing, opts.spacing);
    const axis = direction(), start = camera.position.clone();
    for (let floor = 0; floor < defaults.levels; floor++) {
        const elevation = floor * opts.spacing;
        frame('close', 20, 19 * opts.spacing, opts.spacing, floor);
        close(direction(), axis);
        close(camera.position, start.clone().add(new Vector3(0, elevation, 0)));
        const xy = screen(camera, 0.23, 1.57, false, elevation);
        const hit = paths.sampleFloor(...xy, { camera, width: 1200, height: 800 }, { ...opts, priorityFloor: floor }, false);
        assert.equal(hit.startFloor, floor);
        assert.deepEqual(hit.values, trace(0.23, 1.57, defaults.levels - floor).values);
    }
});

test('free picking inverts the floor projection in both scales', () => {
    const { camera, frame, wheel, drag } = setup();
    frame('perspective', 20, 45);
    wheel(-5000);
    drag(2);
    for (const compressed of [false, true]) {
        for (const [x, z] of [[0, 0], [1.231, -4.82], [-6.44, 7.321]]) {
            const xy = screen(camera, x, z, compressed);
            assert.deepEqual(floorPoint(...xy, { camera, width: 1200, height: 800 }, 20, compressed, 0), [x, z]);
        }
    }
    frame('front', 20, 45);
    assert.equal(floorPoint(600, 400, { camera, width: 1200, height: 800 }, 20, false, 0), null);
});

test('isolating a floor moves the eye and target together and restores the original elevation', () => {
    const { camera, frame, orbit, wheel, isolateFloor, direction } = setup();
    frame('close', 20, 95);
    wheel(-100);
    const initial = camera.position.clone(), target = orbit.target.clone(), axis = direction();
    for (const height of [5, 95, 0]) {
        isolateFloor(height);
        assert.equal(orbit.target.y, height);
        close(direction(), axis);
        close(camera.position, initial.clone().add(new Vector3(0, height - target.y, 0)));
    }
    isolateFloor(null);
    close(camera.position, initial);
    close(orbit.target, target);
});

test('Mirror draws two distinct trails and isolated point sets and can be switched off', () => {
    const data = calculate({ ...defaults, step: 5, levels: 3 });
    const config = { variable: 'y', evaluate: () => 0.5, start: 0, end: 2, step: 1, speed: 2, levels: 3 };
    const run = new FunctionRun({ ...config, mirror: true });
    const opts = { topFloor: 2, spacing: 5, points: true, run, runFloor: null };
    const paths = trajectories(data, opts, 20);
    paths.update(opts, run.current);
    run.play(0);
    run.tick(1000, (a, b) => paths.trail.add(a.values, 0, 0, b.values));
    paths.update(opts, run.current);
    paths.trail.fade(500, 2, false);
    const [, , lines, , base, first, , otherBase, otherFirst] = paths.group.children;
    assert.equal(lines.geometry.drawRange.count, 8);
    assert.equal(base.geometry.attributes.position.getZ(2), -2);
    assert.equal(otherBase.geometry.attributes.position.getZ(2), 2);
    assert.notEqual(first.material.color.getHex(), otherFirst.material.color.getHex());
    assert.ok(paths.highlight.visible);
    paths.update({ ...opts, runFloor: 1 }, run.current);
    assert.ok(!base.visible && !otherBase.visible && first.visible && otherFirst.visible);
    assert.ok(!lines.visible && !paths.highlight.visible);
    run.configure({ ...config, mirror: false });
    paths.update(opts, run.current);
    assert.equal(paths.group.children.length, 7);
    assert.equal(first.geometry.drawRange.count, 3);
    assert.equal(otherFirst.parent, null);
});

test('a persistent function trace isolates floor 1, restores all floors and clears independently', () => {
    const data = calculate({ ...defaults, step: 5, levels: 3 });
    const run = new FunctionRun({ variable: 'x', evaluate: () => 0.5, start: 0, end: 2, step: 1, speed: 2, levels: 3 });
    const opts = { topFloor: 2, spacing: 5, points: true, run, runFloor: 1 };
    const paths = trajectories(data, opts, 20);
    paths.update(opts, run.current);
    const [lines, dots, , , base, first, second] = paths.group.children;
    assert.ok(!lines.visible && !dots.visible && !paths.highlight.visible);
    assert.ok(!base.visible && first.visible && !second.visible);
    assert.equal(first.geometry.drawRange.count, 1);
    run.play(0);
    run.tick(1000);
    paths.update(opts, run.current);
    assert.equal(first.geometry.drawRange.count, 3);
    assert.equal(first.geometry.attributes.position.getX(0), Math.fround(trace(0, 0.5, 2).values[2]));
    paths.trail.fade(30000, 2);
    paths.update({ ...opts, runFloor: null, topFloor: 1 }, run.current);
    assert.ok(lines.visible && dots.visible && paths.highlight.visible && base.visible && first.visible && !second.visible);
    assert.equal(first.geometry.drawRange.count, 3);
    paths.update({ ...opts, run: null, runFloor: null }, null);
    assert.equal(paths.group.children.length, 4);
});

test('free traces start on the requested visible floor in either scale, even outside the radius filter', () => {
    const { camera, frame } = setup();
    frame('top', 20, 45);
    const data = calculate({ ...defaults, step: 5 });
    const opts = { filter: true, radius: 2, topFloor: 9, spacing: 5, pointMode: true, points: true };
    const paths = trajectories(data, opts, 20);
    paths.update(opts, null);
    // Target the same complex coordinate on different floors while varying the selection settings.
    const sample = (floor, changes) => {
        const settings = { ...opts, priorityFloor: floor, ...changes };
        const xy = screen(camera, 8.127, -1.33, settings.compressed, settings.spacing * floor);
        return paths.sampleFloor(...xy, { camera, width: 1200, height: 800 }, settings, true);
    };
    for (const priorityFloor of [NaN, -1, 0.5, 10]) assert.equal(sample(0, { priorityFloor }), null);
    assert.equal(sample(0, { pointMode: false }), null);
    assert.deepEqual(sample(0, { pointFloor: 10 }), sample(0, {}));
    assert.equal(sample(0, { pointFloor: 0, priorityFloor: NaN }), null);
    assert.equal(sample(0, { pointFloor: 0, priorityFloor: 10 }), null);
    for (const compressed of [false, true]) {
        for (const floor of [0, 3, 9, 19]) {
            const settings = { topFloor: 19, compressed, spacing: 2.5 };
            const result = sample(floor, settings);
            assert.equal(result.floor, floor);
            assert.equal(result.startFloor, floor);
            assert.deepEqual(result.values, trace(8.127, -1.33, defaults.levels - floor).values);
            assert.deepEqual(sample(floor, { ...settings, pointFloor: floor === 0 ? 1 : 0 }), result);
        }
    }
    assert.equal(data.count, 81);
});

test('only inferred segments are blue, with the marker on the actual selected floor', () => {
    const data = calculate({ ...defaults, step: 5, levels: 10 });
    const opts = { topFloor: 6, spacing: 3, opacity: 25 };
    const paths = trajectories(data, opts, 20);
    const hit = { ...trace(0, 0, 10), startFloor: 0, floor: 4 };
    const [line, dots, picked, lower, earlier] = paths.highlight.children;
    paths.update(opts, hit);
    assert.deepEqual(line.geometry.drawRange, { start: 8, count: 4 });
    assert.equal(dots.geometry.drawRange.count, 3);
    assert.equal(picked.geometry.index.getX(0), 4);
    assert.equal(lower.geometry.drawRange.count, 8);
    assert.equal(earlier.geometry.drawRange.count, 4);
    paths.update({ ...opts, topFloor: 2 }, hit);
    assert.equal(lower.geometry.drawRange.count, 4);
    assert.equal(earlier.geometry.drawRange.count, 3);
    assert.equal(line.geometry.drawRange.count, 0);
    assert.ok(!picked.visible);
    paths.update(opts, { ...hit, id: 0 });
    assert.equal(lower.geometry.drawRange.count, 0);
    assert.equal(earlier.geometry.drawRange.count, 0);
    assert.equal(line.geometry.drawRange.count, 12);
});

test('highlight and trail start on the traced floor and clip when hidden', () => {
    const data = calculate({ ...defaults, step: 5, levels: 10 });
    const opts = { topFloor: 6, spacing: 3, opacity: 25 };
    const paths = trajectories(data, opts, 20);
    const hit = { ...trace(2, 0, 6), startFloor: 4, floor: 4 };
    paths.update(opts, hit);
    paths.trail.add(hit.values, hit.startFloor, 0);
    paths.trail.fade(100, 6);
    const [line, dots, picked] = paths.highlight.children;
    const [trail, markers] = paths.group.children.slice(2);
    for (const mesh of [line, trail]) {
        assert.equal(mesh.geometry.attributes.position.getY(0), 4);
        assert.equal(mesh.geometry.attributes.position.getY(2), 6);
        assert.equal(mesh.geometry.drawRange.count, 4);
    }
    assert.equal(dots.geometry.drawRange.count, 3);
    assert.equal(markers.geometry.drawRange.count, 3);
    for (let i = 0; i < 3; i++) {
        const j = markers.geometry.index.getX(i);
        assert.equal(markers.geometry.attributes.position.getY(j), 4 + i);
    }
    assert.equal(picked.geometry.index.getX(0), 0);
    assert.ok(picked.visible);
    paths.update({ ...opts, topFloor: 3 }, hit);
    paths.trail.fade(200, 3);
    for (const mesh of [line, dots, trail, markers]) assert.equal(mesh.geometry.drawRange.count, 0);
    assert.ok(!picked.visible);
});

test('filtering dots by floor keeps all connectors and limits picking to visible dots', () => {
    const { camera, frame } = setup();
    frame('front', 20, 10);
    const data = calculate({ ...defaults, step: 5, levels: 3 });
    const options = { topFloor: 2, spacing: 5, opacity: 25, points: true, pointMode: true, priorityFloor: 0 };
    const paths = trajectories(data, options, 20);
    const [lines, dots] = paths.group.children;
    // Recover the visible floors from the actual point indices in this three-floor grid.
    const shown = () => {
        const { index, drawRange: { start, count } } = dots.geometry;
        return new Set(index.array.slice(start, start + count).map(i => i % 3));
    };
    paths.update(options, null);
    paths.group.updateMatrixWorld();
    const connectors = lines.geometry.drawRange.count;
    assert.deepEqual(shown(), new Set([0, 1, 2]));
    for (const pointFloor of [0, 1, 2]) {
        paths.update({ ...options, pointFloor }, null);
        assert.deepEqual(shown(), new Set([pointFloor]));
        assert.equal(lines.geometry.drawRange.count, connectors);
    }
    const onlyFirst = { ...options, pointFloor: 1 };
    paths.update(onlyFirst, null);
    // Pick at a world-space position in the front view using a two-pixel tolerance.
    const pick = (x, y, settings) => {
        const p = new Vector3(x, y, 0).project(camera);
        return paths.pick((1 + p.x) * 600, (1 - p.y) * 400, 2, { camera, width: 1200, height: 800 }, settings);
    };
    assert.equal(pick(0, 0, onlyFirst), null);
    assert.equal(pick(-0.5, 5, onlyFirst).floor, 1);
    assert.ok(pick(0, 0, { ...onlyFirst, pointMode: false }));
    paths.update({ ...onlyFirst, topFloor: 0 }, null);
    assert.equal(shown().size, 0);
    paths.update({ ...options, pointFloor: null }, null);
    assert.deepEqual(shown(), new Set([0, 1, 2]));
});

test('manual dimming matches selection without stacking or changing points', () => {
    const data = calculate({ ...defaults, step: 5 });
    const opts = { topFloor: 9, spacing: 5, opacity: 25, points: true };
    const paths = trajectories(data, opts, 20);
    const [lines, dots] = paths.group.children;
    const selected = { ...trace(2, 0, 10), floor: 0 };
    paths.update(opts, selected);
    const dimmed = lines.material.opacity;
    assert.equal(dimmed, 0.25 * 0.09);
    opts.dimConnectors = true;
    paths.update(opts, selected);
    assert.equal(lines.material.opacity, dimmed);
    assert.ok(paths.highlight.visible);
    paths.update(opts, null);
    assert.equal(lines.material.opacity, dimmed);
    assert.equal(dots.material.opacity, 0.85);
    assert.equal(paths.highlight.visible, false);
    paths.update({ ...opts, opacity: 50 }, null);
    assert.equal(lines.material.opacity, 2 * dimmed);
    paths.update({ ...opts, dimConnectors: false }, null);
    assert.equal(lines.material.opacity, 0.25);
});

test('trail points follow each visible floor for three times the connector lifetime', () => {
    const data = calculate({ ...defaults, step: 5, levels: 3 });
    const { trail, group } = trajectories(data, {}, 20);
    const [lines, dots] = group.children.slice(2);
    trail.add(trace(0, 0, 3).values, 0, 0);
    assert.ok(trail.fade(2500, 1));
    assert.equal(lines.geometry.drawRange.count, 2);
    assert.equal(dots.geometry.drawRange.count, 2);
    const j = dots.geometry.index.getX(1);
    assert.equal(dots.geometry.attributes.position.getY(j), 1);
    assert.equal(dots.geometry.attributes.position.getX(j), -0.5);
    const alpha = dots.geometry.attributes.color.getW(j);
    assert.ok(alpha > lines.geometry.attributes.color.getW(j));
    assert.ok(trail.fade(5000, 1));
    assert.equal(lines.geometry.drawRange.count, 0);
    assert.equal(dots.geometry.drawRange.count, 2);
    assert.ok(trail.fade(7500, 2));
    assert.equal(dots.geometry.drawRange.count, 3);
    assert.ok(dots.geometry.attributes.color.getW(j) < alpha);
    assert.ok(trail.fade(14999, 2));
    assert.equal(trail.fade(15000, 2), false);
    assert.ok(!dots.visible && !lines.visible);
});

test('trail leaves no dot at a clipped connector endpoint', () => {
    const data = calculate({ ...defaults, step: 5, levels: 2 });
    const { trail, group } = trajectories(data, {}, 20);
    const [lines, dots] = group.children.slice(2);
    trail.add([1.00000001, 0, 1e8, 0], 0, 0);
    trail.fade(100, 1);
    assert.equal(lines.geometry.drawRange.count, 2);
    assert.equal(dots.geometry.drawRange.count, 1);
});

test('earlier paths fade independently without clearing the current selection', () => {
    const data = calculate({ ...defaults, step: 5, levels: 10 });
    const opts = { topFloor: 9, spacing: 5, opacity: 25 };
    const paths = trajectories(data, opts, 20);
    const current = { ...trace(-2.1, 3.2, 10), floor: 0 };
    paths.update(opts, current);
    const { trail, highlight, group } = paths;
    const [lines, dots] = group.children.slice(2);
    trail.add(trace(1, 0, 10).values, 0, 0);
    trail.add(trace(0, 0, 10).values, 0, 1000);
    assert.ok(trail.fade(2000, 0));
    assert.equal(dots.geometry.drawRange.count, 2);
    assert.equal(lines.geometry.drawRange.count, 0);
    const color = dots.geometry.attributes.color;
    const alpha = color.getW(0);
    assert.ok(alpha > 0 && alpha < color.getW(dots.geometry.index.getX(1)));
    assert.ok(trail.fade(3500, 4));
    assert.ok(color.getW(0) < alpha);
    assert.equal(lines.geometry.drawRange.count, 8);
    assert.ok(trail.fade(5000, 4));
    assert.equal(dots.geometry.drawRange.count, 6);
    assert.ok(trail.fade(6000, 4));
    assert.ok(!lines.visible && dots.visible);
    assert.ok(trail.fade(15000, 4));
    assert.equal(dots.geometry.drawRange.count, 5);
    assert.equal(trail.fade(16000, 4), false);
    assert.ok(!dots.visible && !lines.visible && highlight.visible);
    trail.add(current.values);
    paths.update(opts, null);
    assert.equal(trail.fade(performance.now(), 9), false);
    assert.equal(highlight.visible, false);
});
