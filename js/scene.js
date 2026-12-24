import * as THREE from 'three';
import { scaleAt } from './orbits.js';
import { cameraControls } from './controls.js';
import { trajectories, disposeGroup } from './trajectories.js';

function guideSamples(edge, compressed) {
    const samples = [-edge, edge];
    if (!compressed) return samples;
    // Sample compressed curves more densely near the origin.
    samples.push(0);
    for (let t = 0.125; t < edge;) {
        samples.push(-t, t);
        if (t < 1) t += 0.125;
        else t += t < 16 ? 1 : 4;
    }
    return samples.sort((a, b) => a - b);
}

function guides(group, size, options) {
    disposeGroup(group);
    const { topFloor, spacing, grid, axes, compressed, critical, zeroLine, oneLine } = options;
    const edge = Math.ceil(size);
    // Project complex coordinates onto the base plane using the same scale as the paths.
    const project = (re, im) => {
        const factor = scaleAt(Math.hypot(re, im), size, compressed);
        return [re * factor, 0, -im * factor];
    };

    // The same projected coordinates are shared by every floor.
    function add(vertices, color, opacity, baseOpacity = opacity, repeat = true) {
        if (!vertices.length) return;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        for (let floor = 0; floor <= (repeat ? topFloor : 0); floor++) {
            const material = new THREE.LineBasicMaterial({
                color, opacity: floor === 0 ? baseOpacity : opacity, transparent: true, depthWrite: false
            });
            const line = new THREE.LineSegments(geometry, material);
            line.position.y = floor * spacing;
            group.add(line);
        }
    }

    const samples = guideSamples(edge, compressed);
    // Join projected samples along one grid line, which can curve under compression.
    function coordinateLine(vertices, k, alongReal = false) {
        let previous;
        for (const t of samples) {
            const point = alongReal ? project(t, k) : project(k, t);
            if (previous) vertices.push(...previous, ...point);
            previous = point;
        }
    }

    if (grid) {
        const inner = [], borders = [];
        for (let k = -edge; k <= edge; k++) {
            const set = Math.abs(k) === edge ? borders : inner;
            coordinateLine(set, k);
            coordinateLine(set, k, true);
        }
        add(inner, '#7399c9', 0.026, 0.105);
        add(borders, '#91bfff', 0.17, 0.26);
    }
    if (axes) {
        const a = project(edge, 0)[0] * 1.08;
        add([-a, 0, 0, a, 0, 0, 0, 0, -a, 0, 0, a], '#a7c6e4', 0.52, 0.52, false);
    }
    if (critical) {
        const line = [];
        coordinateLine(line, 0.5);
        add(line, '#ffc36b', 0.76, 1);
    }
    function verticalLine(real, color) {
        const [x] = project(real, 0);
        const points = Array.from({ length: topFloor + 1 }, (_, i) => new THREE.Vector3(x, i * spacing, 0));
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const style = { color, transparent: true, depthTest: false, depthWrite: false };
        const line = new THREE.Line(geometry, new THREE.LineBasicMaterial(style));
        const markers = new THREE.Points(geometry, new THREE.PointsMaterial({ ...style, size: 5, sizeAttenuation: false }));
        // Stay visible over dense paths and below the active selection.
        line.renderOrder = markers.renderOrder = 4.5;
        group.add(line, markers);
    }
    if (zeroLine) verticalLine(0, '#ff695b');
    if (oneLine) verticalLine(1, '#89f58c');
}

export class Scene {
    constructor(canvas, labels, onPick) {
        this.canvas = canvas;
        this.labels = labels;
        this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
        this.world = new THREE.Scene();
        this.guides = new THREE.Group();
        this.world.add(this.guides);
        this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 1000000);
        this.controls = cameraControls(this.camera, canvas, () => this.draw(), (x, y, tolerance) => {
            if (this.seabed) return this.seabed.pick(this.camera, 2 * x / this.width - 1, 1 - 2 * y / this.height);
            if (!this.paths || this.options.functionMode) return;
            onPick(this.paths.pick(x, y, tolerance, this, this.options) ??
                this.paths.sampleFloor(x, y, this, this.options, false));
        }, (x, y, phase, lock) => {
            if (this.seabed) return null;
            if (phase === 'end') return onPick(null, phase);
            if (!this.paths || this.options.functionMode) return null;
            const hit = this.paths.sampleFloor(x, y, this, this.options, phase === 'start', lock);
            if (!hit) return null;
            onPick(hit, phase);
            return hit.point;
        });
        this.resize();
        new ResizeObserver(() => this.resize()).observe(canvas);
        canvas.addEventListener('webglcontextrestored', () => this.draw());
    }

    resize() {
        const { clientWidth: w, clientHeight: h } = this.canvas;
        if (!w || !h) return;
        const oldAspect = this.camera.aspect;
        const pixelRatio = Math.min(window.devicePixelRatio, 2);
        this.renderer.setPixelRatio(pixelRatio);
        this.renderer.setSize(w, h, false);
        this.width = w;
        this.height = h;
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
        if (this.paths && oldAspect !== this.camera.aspect) {
            const factor = Math.min(1, oldAspect) / Math.min(1, this.camera.aspect);
            this.controls.resize(factor);
        }
        this.draw();
    }

    setData(data, options) {
        this.controls.endDrag();
        const { reMin, reMax, imMin, imMax } = data.config;
        this.size = Math.max(...[reMin, reMax, imMin, imMax].map(Math.abs));
        if (this.paths) {
            for (const group of [this.paths.group, this.paths.highlight]) {
                this.world.remove(group);
                disposeGroup(group);
            }
        }
        this.paths = trajectories(data, options, this.size);
        this.world.add(this.paths.group, this.paths.highlight);
        return this.paths.count;
    }

    update(options, selection) {
        const keys = ['topFloor', 'spacing', 'grid', 'axes', 'compressed', 'critical', 'zeroLine', 'oneLine'];
        if (this.guideSize !== this.size || keys.some(key => options[key] !== this.options[key])) {
            guides(this.guides, this.size, options);
            this.guideSize = this.size;
        }
        if (options.runFloor !== this.options?.runFloor)
            this.controls.isolateFloor(options.runFloor == null ? null : options.runFloor * options.spacing);
        this.options = options;
        this.paths.update(options, selection);
        this.labels.replaceChildren();
        // Create an overlay label that will follow its projected anchor as the camera moves.
        const label = (text, className) => {
            const span = document.createElement('span');
            span.className = className;
            span.textContent = text;
            this.labels.append(span);
            return span;
        };
        this.floors = [];
        if (options.grid) {
            for (let i = 0; i <= options.topFloor; i++)
                this.floors.push(label(String(i).padStart(2, '0'), i === options.topFloor ? 'level current' : 'level'));
        }
        this.axes = options.axes ? [label('Re', 'axis'), label('Im', 'axis')] : [];
        this.draw();
    }

    // Fit the active view to the terrain, the visible stack or a single isolated floor.
    frame(view, extraExtent = 0, focusFloor = 0) {
        if (this.seabed) {
            const { config, limit } = this.seabed;
            const extent = Math.max(config.reMax - config.reMin, config.imMax - config.imMin) / 2;
            this.controls.frame(view, extent, limit, 5, 0, config);
            return;
        }
        if (!this.paths) return;
        const { spacing, topFloor, runFloor } = this.options;
        const height = runFloor == null ? spacing * topFloor : 0;
        this.controls.frame(view, Math.max(Math.ceil(this.size), extraExtent), height, spacing, focusFloor);
        if (runFloor != null) this.controls.isolateFloor(runFloor * spacing);
    }

    placeLabels() {
        const point = new THREE.Vector3();
        // Convert world coordinates to canvas pixels and retain depth for label clipping.
        const project = (x, y, z) => {
            point.set(x, y, z).project(this.camera);
            return { x: (1 + point.x) * this.width / 2, y: (1 - point.y) * this.height / 2, z: point.z };
        };
        const place = (node, pos, dx, dy, hide = false) => {
            const x = pos.x + dx, y = pos.y + dy;
            const behindLegend = y > this.height - 92 && x < (this.width < 620 ? this.width * 0.32 + 20 : 202);
            node.hidden = hide || behindLegend || pos.z < -1 || pos.z > 1 || x < 0 || x > this.width - 22 || y < 0 || y > this.height - 14;
            node.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
        };
        const edge = Math.ceil(this.size);
        const s = edge * scaleAt(Math.SQRT2 * edge, this.size, this.options.compressed);
        let previous = -Infinity;
        for (let i = this.floors.length - 1; i >= 0; i--) {
            const h = i * this.options.spacing;
            const left = [project(s, h, -s), project(-s, h, s), project(-s, h, -s)]
                .reduce((a, b) => a.x < b.x ? a : b, project(s, h, s));
            const hide = Math.abs(left.y - previous) < 18;
            place(this.floors[i], left, this.width < 620 ? -26 : -40, -8, hide);
            if (!hide) previous = left.y;
        }
        if (this.axes.length) {
            const a = edge * scaleAt(edge, this.size, this.options.compressed) * 1.12;
            const re = project(a, 0, 0), im = project(0, 0, -a);
            const origin = project(0, 0, 0);
            for (const [i, p] of [re, im].entries()) {
                const dx = p.x - origin.x, dy = p.y - origin.y;
                const len = Math.hypot(dx, dy) || 1;
                place(this.axes[i], p, dx / len * 10 - 7, dy / len * 10 - 8, len < 16);
            }
        }
    }

    // Combine redraw requests into one animation frame for the active view.
    draw() {
        if (this.pending) return;
        this.pending = requestAnimationFrame(time => {
            this.pending = null;
            const orbit = this.controls.orbit;
            this.controls.navigate(time);
            if (orbit.autoRotate) {
                orbit.update(Math.min(0.1, (time - (this.lastTime || time)) / 1000));
                this.draw();
            }
            this.lastTime = time;
            if (this.seabed) {
                this.seabed.buoys.frame(this.camera, this.height);
                this.seabed.terrain.uniforms.pixelRatio.value = this.renderer.getPixelRatio();
                this.renderer.render(this.seabed.world, this.camera);
                this.seabed.placeLabels(this.camera, this.width, this.height);
            } else {
                if (this.paths?.trail.fade(time, this.options.topFloor, !this.options.run)) this.draw();
                this.renderer.render(this.world, this.camera);
                if (this.paths) this.placeLabels();
            }
        });
    }
}
