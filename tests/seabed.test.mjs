import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { coordinate, depth, sampleSeabed, seabedDefaults, seabedDimensions } from '../js/seabed.js';
import { zerosInBounds } from '../js/seabed-zeros.js';
import { zeta } from '../js/zeta.js';

const three = new URL('../vendor/three/three.module.min.js', import.meta.url).href;
const hooks = registerHooks({
    resolve(name, context, next) {
        return name === 'three' ? { url: three, shortCircuit: true } : next(name, context);
    }
});
const { tileGeometry, shapeTile, SeabedSurface } = await import('../js/seabed-surface.js');
const { PerspectiveCamera, Vector3 } = await import('three');
hooks.deregister();

const grid = { reMin: -20, reMax: 20, imMin: -20, imMax: 20, step: 0.1 };
const small = { reMin: -6, reMax: 2, imMin: -1, imMax: 1, step: 1 };

test('seabed starts with its own asymmetric sampling grid', () => {
    assert.deepEqual(seabedDefaults, { reMin: -50, reMax: 20, imMin: -20, imMax: 100, step: 0.1 });
    assert.deepEqual(seabedDimensions(seabedDefaults), { cols: 701, rows: 1201, count: 841901 });
});

test('seabed supports the full grid at 0.1 and rejects oversized or invalid grids', () => {
    assert.deepEqual(seabedDimensions(grid), { cols: 401, rows: 401, count: 160801 });
    assert.equal(seabedDimensions({ reMin: -100, reMax: 100, imMin: -100, imMax: 100, step: 0.1 }).count, 4004001);
    for (const changes of [{ step: 0.01 }, { step: 0 }, { step: 41 }, { reMax: -20 }, { imMin: NaN }, { imMax: 101 }])
        assert.throws(() => seabedDimensions({ ...grid, ...changes }));
});

test('tile order starts by the origin or its closest available sample', () => {
    for (const config of [grid, { ...grid, imMax: 100 }, { ...grid, reMax: -10, imMin: 10 }]) {
        const { col, row, width, height } = sampleSeabed(config).next().value;
        const x = Math.min(0, config.reMax), y = Math.max(0, config.imMin);
        const i = (x - config.reMin) / config.step, j = (y - config.imMin) / config.step;
        assert.ok(col <= i && i < col + width && row <= j && j < row + height);
    }
});

test('tiles cover every cell exactly once and give adjacent edges identical positions and normals', () => {
    const config = { ...grid, reMin: -4.3, reMax: 3.5, imMin: -3.7, imMax: 5.24 };
    const { rows, cols, count } = seabedDimensions(config);
    const cells = new Uint8Array((rows - 1) * (cols - 1));
    const edges = new Map();
    let samples = 0, shared = 0;
    for (const tile of sampleSeabed(config)) {
        const { col, row, width, height } = tile;
        samples += tile.samples;
        const { position, normal, color, balance } = tileGeometry(tile, config, 1, 10).attributes;
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                if (x < width - 1 && y < height - 1) cells[(row + y) * (cols - 1) + col + x]++;
                if (x && y && x !== width - 1 && y !== height - 1) continue;
                const key = (row + y) * cols + col + x;
                const start = 3 * (y * width + x);
                const values = [position, normal, color].map(a => a.array.slice(start, start + 3));
                values.push(balance.getX(y * width + x), balance.getY(y * width + x));
                if (edges.has(key)) {
                    assert.deepEqual(values, edges.get(key));
                    shared++;
                }
                edges.set(key, values);
            }
        }
    }
    assert.ok(shared > 0);
    assert.ok(cells.every(v => v === 1));
    assert.equal(samples, count);
});

test('component palettes compare zeta outputs before clipping, with a neutral zero and pole', () => {
    const tile = sampleSeabed(small).next().value;
    const geometry = tileGeometry(tile, small, 1, 0.01);
    const { balance } = geometry.attributes;
    // Locate a regular sample in the tile by its complex coordinates on this unit grid.
    const index = (x, y) => (y - small.imMin) * tile.width + x - small.reMin;
    assert.equal(balance.count, tile.width * tile.height);
    assert.equal(balance.getX(index(0, 0)), 1);
    assert.ok(Math.abs(balance.getY(index(0, 0)) + Math.SQRT1_2) < 0.00002);
    for (const x of [-2, 1]) {
        assert.equal(balance.getX(index(x, 0)), 0);
        assert.equal(balance.getY(index(x, 0)), 0);
    }
    for (const y of [-1, 1]) {
        const [a, b] = zeta(1, y);
        const m = Math.hypot(a, b);
        assert.ok(Math.abs(balance.getX(index(1, y)) - (Math.abs(a) - Math.abs(b)) / m) < 0.00002);
        assert.ok(Math.abs(balance.getY(index(1, y)) - (a - b) / (Math.SQRT2 * m)) < 0.00002);
    }
    const original = balance.array.slice();
    shapeTile(geometry, small, 4, 100);
    assert.deepEqual(balance.array, original);
});

test('trivial zeros reach 0, the pole is a hole and elevations scale linearly until clipped', () => {
    assert.equal(coordinate(-0.3, 3, 0.1), 0);
    const tile = sampleSeabed(small).next().value;
    const geometry = tileGeometry(tile, small, 1, 10);
    const { position, color } = geometry.attributes;
    // Find the vertex on the real axis, one row above the minimum imaginary coordinate.
    const index = x => tile.width + x - small.reMin;
    for (const x of [-6, -4, -2]) assert.equal(Math.abs(position.getY(index(x))), 0);
    assert.equal(position.getY(index(0)), -0.5);
    assert.ok(Math.abs(position.getY(index(2)) + Math.PI ** 2 / 6) < 1e-6);
    assert.ok(!geometry.index.array.includes(index(1)));
    assert.ok(geometry.index.array.includes(index(0)));
    assert.equal(position.getZ(0), 1);
    const shallow = color.getY(index(0));
    const before = tile.values.slice();
    shapeTile(geometry, small, 3, 2);
    assert.equal(position.getY(index(0)), -1.5);
    assert.equal(position.getY(index(2)), -2);
    assert.ok(color.getY(index(0)) < shallow);
    assert.deepEqual(tile.values, before);
    assert.equal(depth(3, 2, 10), 6);
});

test('picking preserves the true magnitude and the selection guide follows depth changes', () => {
    let picked;
    const surface = new SeabedSurface(small, 1, 10, sample => { picked = sample; });
    surface.add(sampleSeabed(small).next().value);
    const camera = new PerspectiveCamera(30, 1, 0.01, 100);
    camera.position.set(0, 10, 0);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    surface.pick(camera, 0, 0);
    assert.deepEqual(picked, { re: 0, im: 0, magnitude: 0.5 });
    surface.reshape(10, 3);
    assert.equal(surface.line.geometry.attributes.position.getY(1), -3);
    assert.equal(surface.selection.magnitude, 0.5);
    surface.select(null);
    assert.equal(surface.marker.visible, false);
    surface.dispose();
});

test('zero catalog contains 55 default and 108 full-range roots, all verified independently with zeta', () => {
    assert.equal(zerosInBounds(seabedDefaults).length, 55);
    const zeros = zerosInBounds({ reMin: -100, reMax: 100, imMin: -100, imMax: 100 });
    assert.equal(zeros.length, 108);
    assert.equal(new Set(zeros.map(z => z.re + ',' + z.im)).size, 108);
    for (const zero of zeros) {
        const [a, b] = zeta(zero.re, zero.im);
        assert.ok(Math.hypot(a, b) < 1e-10);
        if (zero.trivial) assert.equal(zero.re, -2 * zero.number);
        else assert.ok(zeros.some(z => z.number === zero.number && z.im === -zero.im && !z.trivial));
    }
    assert.equal(zerosInBounds(grid).length, 12);
    assert.deepEqual(zerosInBounds({ ...grid, reMin: 0.5, imMin: 14 }).map(z => z.im), [14.134725141734695]);
    assert.equal(zerosInBounds({ ...grid, reMin: 0.50001 }).length, 0);
});

test('off-grid zero vertices join the surface, cover the original area and stay at zero when rescaled', () => {
    for (const step of [0.1, 0.5, 1, 3, 6]) {
        const config = { reMin: -3, reMax: 3, imMin: 12, imMax: 24, step };
        let count = 0, area = 0;
        for (const tile of sampleSeabed(config)) {
            const geometry = tileGeometry(tile, config, 1, 10);
            shapeTile(geometry, config, 8, 0.2);
            const { position, normal, balance } = geometry.attributes;
            const indices = geometry.index.array;
            for (const [id, zero] of geometry.userData.zeros) {
                assert.ok(indices.includes(id));
                assert.equal(position.getX(id), Math.fround(zero.re));
                assert.equal(position.getZ(id), Math.fround(-zero.im));
                assert.equal(position.getY(id), 0);
                assert.equal(normal.getY(id), 1);
                assert.equal(balance.getX(id), 0);
                assert.equal(balance.getY(id), 0);
                count++;
            }
            for (let i = 0; i < indices.length; i += 3) {
                const a = indices[i], b = indices[i + 1], c = indices[i + 2];
                const dx = j => position.getX(j) - position.getX(a);
                const dy = j => position.getZ(a) - position.getZ(j);
                const twice = dx(b) * dy(c) - dy(b) * dx(c);
                assert.ok(twice > 0);
                area += 0.5 * twice;
            }
        }
        assert.equal(count, 2);
        assert.ok(Math.abs(area - 72) < 1e-6);
    }
});

test('a zero on a shared tile edge gets two seamless vertices and one buoy', () => {
    const config = { reMin: -2, reMax: 2, imMin: 13, imMax: 15, step: 0.03125 };
    const surface = new SeabedSurface(config, 1, 10, () => {});
    for (const tile of sampleSeabed(config)) surface.add(tile);
    const hits = surface.tiles.children.filter(mesh => mesh.geometry.userData.zeros.size);
    assert.equal(hits.length, 2);
    assert.equal(surface.buoys.loaded.size, 1);
    const position = mesh => {
        const { geometry } = mesh;
        const index = geometry.userData.zeros.keys().next().value;
        assert.ok(geometry.index.array.includes(index));
        return new Vector3().fromBufferAttribute(geometry.attributes.position, index);
    };
    assert.deepEqual(position(hits[0]), position(hits[1]));
    surface.dispose();
});

test('partial upper cells contain zeros beyond the last whole step and respect both bounds', () => {
    const config = { reMin: -2, reMax: 0.6, imMin: 11, imMax: 14.2, step: 2 };
    const tile = sampleSeabed(config).next().value;
    const geometry = tileGeometry(tile, config, 1, 10);
    assert.equal(geometry.userData.zeros.size, 1);
    geometry.computeBoundingBox();
    assert.equal(geometry.boundingBox.max.x, Math.fround(config.reMax));
    assert.equal(geometry.boundingBox.min.z, Math.fround(-config.imMax));
});

test('a coarse cell touching the pole still connects the zero on its opposite corner', () => {
    const config = { reMin: -2, reMax: 1, imMin: 0, imMax: 3, step: 3 };
    const tile = sampleSeabed(config).next().value;
    const geometry = tileGeometry(tile, config, 1, 10);
    assert.ok(geometry.index.array.includes(0));
    assert.ok(!geometry.index.array.includes(1));
});

test('a pennant takes picking priority and hiding it preserves the original terrain', () => {
    const config = { ...small, reMin: -3, reMax: -1, step: 0.125 };
    let picked;
    const surface = new SeabedSurface(config, 1, 10, sample => { picked = sample; });
    surface.add(sampleSeabed(config).next().value);
    const mesh = surface.tiles.children[0];
    assert.equal(mesh.geometry.attributes.position.count, 289);
    assert.equal(surface.buoys.loaded.size, 1);
    const camera = new PerspectiveCamera(30, 1, 0.01, 100);
    camera.position.set(-2, 5, 8);
    camera.lookAt(-2, 0, 0);
    camera.updateMatrixWorld();
    surface.buoys.frame(camera, 800);
    const group = surface.buoys.groups[0];
    const flag = new Vector3(0.16, 0.79, 0);
    const instance = group.userData.zeros.findIndex(z => z.re === -2);
    const matrix = group.matrixWorld.clone();
    group.getMatrixAt(instance, matrix);
    flag.applyMatrix4(matrix).project(camera);
    surface.pick(camera, flag.x, flag.y);
    assert.equal(picked.number, 1);
    assert.equal(picked.trivial, true);
    surface.buoys.show(false, true);
    surface.pick(camera, flag.x, flag.y);
    assert.notEqual(picked?.number, 1);
    assert.equal(surface.tiles.children[0], mesh);
    surface.dispose();
});
