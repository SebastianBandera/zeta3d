import * as THREE from 'three';
import { coordinate, depth } from './seabed.js';
import { insertZeros, tileZeros, zerosInBounds } from './seabed-zeros.js';
import { Terrain } from './seabed-terrain.js';
import { Buoys } from './seabed-buoys.js';

export const colors = ['#78f75a', '#36e895', '#1dddc2', '#21cff0', '#75bcff'];
const palette = colors.map(hex => new THREE.Color(hex));
const gradient = Array.from({ length: 257 }, (_, i) => {
    const k = Math.min(3, i >> 6);
    return palette[k].clone().lerp(palette[k + 1], i / 64 - k);
});

function slope(before, current, after, step) {
    if (!Number.isFinite(before)) return Number.isFinite(after) ? (after - current) / step : 0;
    if (!Number.isFinite(after)) return (current - before) / step;
    return (after - before) / (2 * step);
}

// Map a mesh vertex to the sample array, which has an extra row and column on each side.
function offset(tile, index) {
    return index + 2 * Math.floor(index / tile.width) + tile.width + 3;
}

function topology(tile, positions) {
    const { width, height, values } = tile;
    const indices = new Uint16Array(6 * (width - 1) * (height - 1));
    // Inserted zero vertices are valid even though they have no entry in the sample array.
    const valid = i => i >= width * height || Number.isFinite(values[offset(tile, i)]);
    let n = 0;
    for (let j = 0; j < height - 1; j++) {
        for (let i = 0; i < width - 1; i++) {
            const a = j * width + i, b = a + width;
            // Keep the opposite half of the cell when the pole lies on the diagonal.
            const flip = !valid(a + 1) || !valid(b);
            indices[n++] = a;
            indices[n++] = a + 1;
            indices[n++] = flip ? b + 1 : b;
            indices[n++] = b;
            indices[n++] = flip ? a : a + 1;
            indices[n++] = b + 1;
        }
    }
    const faces = insertZeros(indices, positions, width * height);
    // Remove faces touching the pole only after subdividing its neighborhood.
    n = 0;
    for (let i = 0; i < faces.length; i += 3) {
        if (!valid(faces[i]) || !valid(faces[i + 1]) || !valid(faces[i + 2])) continue;
        faces[n++] = faces[i];
        faces[n++] = faces[i + 1];
        faces[n++] = faces[i + 2];
    }
    return faces.subarray(0, n);
}

// Recompute heights, normals and depth colors from cached magnitudes when the depth scale changes.
export function shapeTile(geometry, config, factor, limit) {
    const tile = geometry.userData.tile;
    const { width, height, values } = tile;
    const { position, normal, color } = geometry.attributes;
    const stride = width + 2;
    // Use clipped depths for the neighboring samples as well as the vertex itself.
    const d = i => depth(values[i], factor, limit);
    const vector = new THREE.Vector3();
    for (let i = 0; i < width * height; i++) {
        const k = offset(tile, i), h = d(k);
        if (!Number.isFinite(h)) continue;
        position.setY(i, -h);
        const tint = gradient[Math.round(256 * h / limit)];
        color.setXYZ(i, tint.r, tint.g, tint.b);
        // World Z points toward negative imaginary values.
        vector.set(slope(d(k - 1), h, d(k + 1), config.step), 1,
            -slope(d(k - stride), h, d(k + stride), config.step)).normalize();
        normal.setXYZ(i, vector.x, vector.y, vector.z);
    }
    // The tips are local maxima. Keep identical normals on both sides of
    // a tile boundary and retain the halo-derived slopes on regular samples.
    for (const [i] of geometry.userData.zeros) {
        position.setY(i, 0);
        normal.setXYZ(i, 0, 1, 0);
        color.setXYZ(i, gradient[0].r, gradient[0].g, gradient[0].b);
    }
    position.needsUpdate = normal.needsUpdate = color.needsUpdate = true;
    geometry.computeBoundingSphere();
}

// Build a tile mesh with shared edge samples and extra vertices for zeros between samples.
export function tileGeometry(tile, config, factor, limit, zeros = zerosInBounds(config)) {
    const { width, height, col, row } = tile;
    const xs = Float32Array.from({ length: width }, (_, i) => coordinate(config.reMin, col + i, config.step, config.reMax));
    const ys = Float32Array.from({ length: height }, (_, j) => coordinate(config.imMin, row + j, config.step, config.imMax));
    const { byIndex, extra } = tileZeros(xs, ys, zeros);
    const length = 3 * (width * height + extra.length);
    const geometry = new THREE.BufferGeometry();
    geometry.userData.tile = tile;
    geometry.userData.zeros = byIndex;
    const positions = new THREE.BufferAttribute(new Float32Array(length), 3);
    for (let j = 0; j < height; j++) {
        for (let i = 0; i < width; i++)
            positions.setXYZ(j * width + i, xs[i], 0, -ys[j]);
    }
    extra.forEach(({ re, im }, i) => positions.setXYZ(width * height + i, re, 0, -im));
    geometry.setAttribute('position', positions);
    geometry.setAttribute('normal', new THREE.BufferAttribute(new Int16Array(length), 3, true));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(length), 3, true));
    const balance = extra.length ? new Int16Array(2 * (width * height + extra.length)) : tile.balance;
    if (extra.length) balance.set(tile.balance);
    const attribute = new THREE.BufferAttribute(balance, 2, true);
    for (const i of byIndex.keys()) attribute.setXY(i, 0, 0);
    geometry.setAttribute('balance', attribute);
    geometry.setIndex(new THREE.BufferAttribute(topology(tile, positions), 1));
    shapeTile(geometry, config, factor, limit);
    return geometry;
}

function guides(world, config) {
    const { reMin, reMax, imMin, imMax } = config;
    const grid = [], axes = [], critical = [];
    for (let x = Math.ceil(reMin); x <= reMax; x++) grid.push(x, 0, -imMin, x, 0, -imMax);
    for (let y = Math.ceil(imMin); y <= imMax; y++) grid.push(reMin, 0, -y, reMax, 0, -y);
    if (imMin <= 0 && imMax >= 0) axes.push(reMin, 0, 0, reMax, 0, 0);
    if (reMin <= 0 && reMax >= 0) axes.push(0, 0, -imMin, 0, 0, -imMax);
    if (reMin <= 0.5 && reMax >= 0.5) critical.push(0.5, 0, -imMin, 0.5, 0, -imMax);
    // Draw independent guide segments at sea level with a separate visibility toggle for each group.
    function lines(vertices, color, opacity) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        const line = new THREE.LineSegments(geometry,
            new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
        world.add(line);
        return line;
    }
    return {
        grid: lines(grid, '#b7d8ff', 0.18),
        axes: lines(axes, '#f0f7ff', 0.85),
        critical: lines(critical, '#ffb429', 1)
    };
}

// Own the terrain, guides, zero markers and selection for one Seabed grid.
export class SeabedSurface {
    constructor(config, factor, limit, onPick, labels) {
        this.config = config;
        this.zeros = zerosInBounds(config);
        this.labels = labels;
        this.factor = factor;
        this.limit = limit;
        this.onPick = onPick;
        this.world = new THREE.Scene();
        this.tiles = new THREE.Group();
        this.terrain = new Terrain(this.world, limit);
        this.buoys = new Buoys(this.world, this.zeros);
        this.world.add(this.tiles);
        this.guides = guides(this.world, config);
        const style = { color: '#ffdc75', transparent: true, depthTest: false, depthWrite: false };
        this.marker = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({
            ...style, size: 9, sizeAttenuation: false
        }));
        this.line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial(style));
        this.marker.renderOrder = this.line.renderOrder = 2;
        this.marker.visible = this.line.visible = false;
        this.world.add(this.marker, this.line);
    }

    // Attach a completed tile and register the zeros it contributes to the buoy layer.
    add(tile) {
        const geometry = tileGeometry(tile, this.config, this.factor, this.limit, this.zeros);
        this.tiles.add(new THREE.Mesh(geometry, this.terrain.material));
        this.buoys.add(geometry.userData.zeros.values());
    }

    placeLabels(camera, width, height) {
        const { reMin, reMax, imMin, imMax } = this.config;
        // Anchor a label at sea level and hide it when its projected position leaves the viewport.
        const place = (label, re, im, visible) => {
            const p = new THREE.Vector3(re, 0, -im).project(camera);
            const x = Math.round((1 + p.x) * width / 2), y = Math.round((1 - p.y) * height / 2);
            label.hidden = !visible || Math.abs(p.z) > 1 || x < 10 || x > width - 20 || y < 16 || y > height;
            label.style.transform = 'translate(' + (x - 6) + 'px,' + (y - 17) + 'px)';
        };
        const { axes, grid } = this.guides;
        place(this.labels.re, reMax, 0, axes.visible && imMin <= 0 && imMax >= 0);
        place(this.labels.im, 0, imMax, axes.visible && reMin <= 0 && reMax >= 0);
        place(this.labels.level, reMin, imMin, grid.visible);
    }

    reshape(factor, limit) {
        this.factor = factor;
        this.limit = limit;
        this.terrain.uniforms.depthLimit.value = limit;
        for (const mesh of this.tiles.children) shapeTile(mesh.geometry, this.config, factor, limit);
        if (this.selection) this.mark(this.selection);
    }

    // Pick a buoy first, then the closest vertex of the triangle under the pointer.
    pick(camera, x, y) {
        const ray = new THREE.Raycaster();
        ray.setFromCamera({ x, y }, camera);
        const buoy = this.buoys.pick(ray);
        if (buoy) return this.select(buoy);
        const hit = ray.intersectObjects(this.tiles.children, false)[0];
        if (!hit) return this.select(null);
        const { face, point, object: { geometry } } = hit;
        const tile = geometry.userData.tile;
        const vertex = new THREE.Vector3();
        const distance = i => vertex.fromBufferAttribute(geometry.attributes.position, i).distanceToSquared(point);
        const index = [face.b, face.c].reduce((a, b) => distance(a) <= distance(b) ? a : b, face.a);
        const zero = geometry.userData.zeros.get(index);
        if (zero) return this.select(zero);
        const { reMin, imMin, step } = this.config;
        this.select({
            re: coordinate(reMin, tile.col + index % tile.width, step, this.config.reMax),
            im: coordinate(imMin, tile.row + Math.floor(index / tile.width), step, this.config.imMax),
            magnitude: tile.values[offset(tile, index)]
        });
    }

    // Keep the marker and the panel synchronized, including when the selection is cleared.
    select(sample) {
        this.selection = sample;
        this.mark(sample);
        this.onPick(sample);
    }

    mark(sample) {
        this.marker.visible = this.line.visible = !!sample;
        if (sample) {
            const { re, im, magnitude } = sample;
            const point = new THREE.Vector3(re, -depth(magnitude, this.factor, this.limit), -im);
            this.marker.geometry.setFromPoints([point]);
            this.line.geometry.setFromPoints([new THREE.Vector3(re, 0, -im), point]);
            this.marker.geometry.computeBoundingSphere();
            this.line.geometry.computeBoundingSphere();
        }
    }

    // Release tile buffers, guide materials and instanced buoys when replacing the grid.
    dispose() {
        this.world.traverse(object => object.geometry?.dispose());
        for (const object of this.world.children) {
            object.material?.dispose();
            if (object.isInstancedMesh) object.dispose();
        }
        this.terrain.material.dispose();
    }
}
