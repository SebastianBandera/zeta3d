import * as THREE from 'three';
import { filteredLengths, scaleAt, trace } from './orbits.js';
import { supported } from './zeta.js';

const gold = new THREE.Color('#ffdd80'), cyan = new THREE.Color('#5ddaff');
const colors = ['#ff78d0', '#ba82ff', '#778fff', '#36caff', '#41ffcc'].map(value => new THREE.Color(value));

// Build the path colors and legend from the same imaginary-coordinate scale.
export function imaginaryScale({ imMin, imMax }) {
    // Only the outer transitions stretch. A narrower grid crops the original palette.
    const stops = [Math.min(imMin, -20), -10, 0, 10, Math.max(imMax, 20)];
    // Interpolate between the two palette stops surrounding the starting imaginary value.
    function colorAt(im) {
        let i = 0;
        while (i < stops.length - 2 && im > stops[i + 1]) i++;
        const t = THREE.MathUtils.clamp((im - stops[i]) / (stops[i + 1] - stops[i]), 0, 1);
        return colors[i].clone().lerp(colors[i + 1], t);
    }
    const percent = im => 100 * (im - imMin) / (imMax - imMin) + '%';
    const visible = [imMin, ...stops.filter(im => im > imMin && im < imMax), imMax];
    const gradient = visible.map(im => '#' + colorAt(im).getHexString() + ' ' + percent(im)).join(', ');
    const middle = imMin < 0 && imMax > 0 ? 0 : (imMin + imMax) / 2;
    return { colorAt, gradient, middle, middlePosition: percent(middle) };
}

// Release the geometry and material of each layer before removing it from the group.
export function disposeGroup(group) {
    for (const child of group.children) {
        child.geometry.dispose();
        child.material.dispose();
    }
    group.clear();
}

// Build points or independent line segments over a shared position buffer.
// Each point uses one index and each segment uses a pair. Omit colors for a uniform tint.
function layer(position, color, indices, dots) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', position);
    if (color) geometry.setAttribute('color', color);
    geometry.setIndex(indices);
    const style = { vertexColors: !!color, transparent: true, depthTest: false, depthWrite: false };
    const mesh = dots
        ? new THREE.Points(geometry, new THREE.PointsMaterial({ ...style, size: 2.3, sizeAttenuation: false }))
        : new THREE.LineSegments(geometry, new THREE.LineBasicMaterial(style));
    mesh.frustumCulled = false;
    mesh.renderOrder = dots ? 4 : 3;
    return mesh;
}

const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const raycaster = new THREE.Raycaster();

// Free dragging requires a visible priority floor, regardless of the point filter.
export function traceFloor({ pointMode, priorityFloor: floor, topFloor }) {
    return pointMode && Number.isInteger(floor) && floor >= 0 && floor <= topFloor ? floor : null;
}

// Round to increments of 1 / units. Ctrl-drag uses 2 to snap to half-integers.
function roundCoordinate(value, units = 1e10) {
    const rounded = Math.round(value * units);
    return rounded === 0 ? 0 : rounded / units;
}

// Project a canvas position onto the active floor and return its complex coordinates,
// or null when the ray misses the visible plane or the input is out of range.
export function floorPoint(x, y, { camera, width, height }, extent, compressed, elevation, lock) {
    if (x < 0 || y < 0 || x > width || y > height) return null;
    raycaster.setFromCamera({ x: 2 * x / width - 1, y: 1 - 2 * y / height }, camera);
    const ray = raycaster.ray;
    if (Math.abs(ray.direction.y) < 1e-9) return null;
    floorPlane.constant = -elevation;
    const p = ray.intersectPlane(floorPlane, new THREE.Vector3());
    if (!p) return null;
    const depth = -p.clone().applyMatrix4(camera.matrixWorldInverse).z;
    if (depth < camera.near || depth > camera.far) return null;
    const r = Math.hypot(p.x, p.z);
    // Invert the radial projection used by both the samples and the guides.
    if (compressed && r) p.multiplyScalar(Math.expm1(r * Math.log1p(extent) / extent) / r);
    // In the top view, +Re points right (+X) and +Im points up (−Z).
    return constrainedPoint(roundCoordinate(p.x), roundCoordinate(-p.z), lock);
}

function constrainedPoint(re, im, lock) {
    if (lock) {
        // Constrain the original complex coordinates, independent of the camera and display scale.
        const [a, b] = lock.anchor;
        if (lock.axis === null) {
            if (!Number.isFinite(re) || !Number.isFinite(im) || (re === a && im === b)) return null;
            lock.axis = Math.abs(re - a) >= Math.abs(im - b) ? 'Re' : 'Im';
        }
        if (lock.axis === 'Re') im = roundCoordinate(b, 2);
        else re = roundCoordinate(a, 2);
    }
    return supported(re, im) ? [re, im] : null;
}

// Keep the trail in two draw calls, with per-vertex alpha and a fixed memory bound.
function createTrail(group, levels, place) {
    const lineDuration = 5000, dotDuration = 3 * lineDuration;
    const interval = 1000 / 64, capacity = Math.ceil(dotDuration / interval);
    const history = [];
    const vertices = new THREE.BufferAttribute(new Float32Array(3 * capacity * levels), 3);
    const lineColors = new THREE.BufferAttribute(new Float32Array(4 * capacity * levels), 4);
    const dotColors = new THREE.BufferAttribute(new Float32Array(4 * capacity * levels), 4);
    const segments = new THREE.BufferAttribute(new Uint16Array(2 * capacity * (levels - 1)), 1);
    const points = new THREE.BufferAttribute(new Uint16Array(capacity * levels), 1);
    const lines = layer(vertices, lineColors, segments, false);
    const dots = layer(vertices, dotColors, points, true);
    lines.material.opacity = 0.42;
    dots.material.size = 4;
    dots.material.opacity = 0.72;
    lines.renderOrder = dots.renderOrder = 4;
    lines.visible = dots.visible = false;
    group.add(lines, dots);

    // Record previous paths in a bounded history, evicting the oldest entries first.
    function add(values, startFloor = 0, time = performance.now(), mirrorValues = null) {
        // Sample both paths together so the frame limiter never drops just one side.
        if (history.length && time - history.at(-1).time < interval) return;
        if (values) history.push({ values, startFloor, time, color: gold });
        if (mirrorValues) history.push({ values: mirrorValues, startFloor, time, color: cyan });
        while (history.length > capacity) history.shift();
    }

    function removeMirror() {
        for (let i = history.length - 1; i >= 0; i--)
            if (history[i].color === cyan) history.splice(i, 1);
        if (!history.length) clear();
    }

    // Reset both draw ranges so the next drag cannot show stale points or connectors.
    function clear() {
        history.length = 0;
        lines.visible = dots.visible = false;
        lines.geometry.setDrawRange(0, 0);
        dots.geometry.setDrawRange(0, 0);
    }

    function drawPath({ values, startFloor, time, color }, now, topFloor, showDots, counts) {
        const age = Math.max(0, now - time);
        const lineAlpha = Math.max(0, 1 - age / lineDuration) ** 1.5;
        const dotAlpha = (1 - age / dotDuration) ** 1.5;
        const steps = Math.min(topFloor - startFloor + 1, values.length / 2);
        for (let i = 0; i < steps; i++) {
            const j = counts.vertices++;
            if (place(vertices, j, startFloor + i, values[2 * i], values[2 * i + 1]) && showDots) {
                points.setX(counts.dots++, j);
                dotColors.setXYZW(j, gold.r, gold.g, gold.b, dotAlpha);
            }
            if (lineAlpha > 0) {
                lineColors.setXYZW(j, color.r, color.g, color.b, lineAlpha);
                if (i) {
                    segments.setX(counts.indices++, j - 1);
                    segments.setX(counts.indices++, j);
                }
            }
        }
    }

    // Update opacity and draw ranges, returning whether the trail needs another frame.
    function fade(now, topFloor, showDots = true) {
        if (!history.length) return false;
        const duration = showDots ? dotDuration : lineDuration;
        while (history.length && now - history[0].time >= duration) history.shift();
        const counts = { vertices: 0, indices: 0, dots: 0 };
        for (const path of history) {
            if (path.startFloor <= topFloor) drawPath(path, now, topFloor, showDots, counts);
        }
        const { indices: count, dots: dotCount } = counts;
        lines.visible = count > 0;
        dots.visible = dotCount > 0;
        if (lines.visible) lineColors.needsUpdate = segments.needsUpdate = true;
        if (dots.visible) dotColors.needsUpdate = points.needsUpdate = true;
        vertices.needsUpdate = true;
        lines.geometry.setDrawRange(0, count);
        dots.geometry.setDrawRange(0, dotCount);
        return history.length > 0;
    }
    return { add, clear, fade, removeMirror };
}

// One append-only buffer per floor lets the floor selector switch instantly.
function functionPoints(group, run, extent, compressed, far, color) {
    const floors = Array.from({ length: run.levels }, () => {
        const position = new THREE.BufferAttribute(new Float32Array(3 * run.capacity), 3);
        position.setUsage(THREE.DynamicDrawUsage);
        const dots = layer(position, null, null, true);
        dots.material.color.copy(color);
        dots.material.size = 4;
        dots.material.opacity = 0.88;
        dots.renderOrder = 4.2;
        dots.geometry.setDrawRange(0, 0);
        group.add(dots);
        return dots;
    });
    let appended = 0;
    // Append only new samples, including those on floors currently hidden by the filter.
    function update(top, only) {
        for (let floor = 0; floor < floors.length; floor++) {
            const dots = floors[floor];
            dots.visible = floor <= top && (only == null || floor === only);
            if (appended === run.count) continue;
            const { attributes: { position }, drawRange } = dots.geometry;
            const start = drawRange.count;
            for (let i = appended; i < run.count; i++) {
                if (floor >= run.lengths[i]) continue;
                const j = 2 * (i * run.levels + floor);
                const x = run.values[j], z = -run.values[j + 1];
                const k = scaleAt(Math.hypot(x, z), extent, compressed);
                if (Math.max(Math.abs(x * k), Math.abs(z * k)) <= far)
                    position.setXYZ(drawRange.count++, x * k, floor, z * k);
            }
            if (drawRange.count === start) continue;
            // A hidden floor may accumulate updates before the next GPU upload.
            const from = position.updateRanges[0]?.start ?? 3 * start;
            position.clearUpdateRanges();
            position.addUpdateRange(from, 3 * drawRange.count - from);
            position.needsUpdate = true;
        }
        appended = run.count;
    }
    // Free every floor buffer when its trace is cleared or replaced.
    function dispose() {
        for (const dots of floors) {
            group.remove(dots);
            dots.geometry.dispose();
            dots.material.dispose();
        }
    }
    return { run, update, dispose };
}

function floorIndices(visible, lengths, levels, clipped) {
    // A stable shuffle keeps any one color from dominating transparent crossings.
    let seed = 47;
    for (let i = visible.length - 1; i > 0; i--) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const j = seed % (i + 1);
        [visible[i], visible[j]] = [visible[j], visible[i]];
    }
    const points = [], segments = [], ends = [];
    for (let floor = 0; floor < levels; floor++) {
        for (const id of visible) {
            if (floor >= lengths[id]) continue;
            const j = id * levels + floor;
            if (!clipped[j]) points.push(j);
            if (floor > 0) segments.push(j - 1, j);
        }
        ends.push([points.length, segments.length]);
    }
    return { points, segments, ends };
}

// One vertex per sample and two floor-ordered index lists. Changing
// the top floor only changes the draw ranges.
export function trajectories(data, options, extent) {
    const { values, config: { levels }, count } = data;
    const palette = imaginaryScale(data.config);
    const { compressed } = options;
    const lengths = filteredLengths(data, options);
    const group = new THREE.Group();
    const highlight = new THREE.Group();
    const position = new THREE.BufferAttribute(new Float32Array(3 * levels * count), 3);
    const color = new THREE.BufferAttribute(new Float32Array(3 * levels * count), 3);
    const clipped = new Uint8Array(levels * count);
    const visible = [];
    // Clip terminal outliers before converting coordinates to float32.
    const far = Math.max(50000, extent * 5000);
    // Write a projected vertex. A clipped endpoint keeps the connector but has no visible dot.
    function place(buffer, index, floor, x, im) {
        const factor = scaleAt(Math.hypot(x, im), extent, compressed);
        x *= factor;
        const z = -im * factor;
        if (Math.max(Math.abs(x), Math.abs(z)) <= far) {
            buffer.setXYZ(index, x, floor, z);
            return true;
        }
        const px = buffer.getX(index - 1), pz = buffer.getZ(index - 1);
        const t = far / Math.max(Math.abs(x - px), Math.abs(z - pz));
        buffer.setXYZ(index, px + (x - px) * t, floor - 1 + t, pz + (z - pz) * t);
        return false;
    }

    let pathCount = 0;
    for (let id = 0; id < count; id++) {
        if (!lengths[id]) continue;
        if (lengths[id] > 1) pathCount++;
        visible.push(id);
        const first = id * levels;
        const c = palette.colorAt(values[first * 2 + 1]);
        if (lengths[id] === 1) c.multiplyScalar(0.48);
        for (let floor = 0; floor < lengths[id]; floor++) {
            const j = first + floor;
            clipped[j] = !place(position, j, floor, values[2 * j], values[2 * j + 1]);
            color.setXYZ(j, c.r, c.g, c.b);
        }
    }

    const { points, segments, ends } = floorIndices(visible, lengths, levels, clipped);
    const lines = layer(position, color, segments, false);
    const dots = layer(position, color, points, true);
    group.add(lines, dots);
    const trail = createTrail(group, levels, place);
    const focus = new THREE.BufferAttribute(new Float32Array(3 * levels), 3);
    const nodes = Array.from({ length: levels }, (_, i) => i);
    const links = nodes.slice(1).flatMap(i => [i - 1, i]);
    const selectedLine = layer(focus, null, links, false);
    const selectedDots = layer(focus, null, nodes, true);
    const picked = layer(focus, null, [0], true);
    selectedLine.material.color.set('#ffed99');
    selectedLine.renderOrder = 5;
    selectedDots.material.color.set('#fff1a4');
    selectedDots.material.size = 6;
    selectedDots.renderOrder = 6;
    picked.material.color.set('#48ffce');
    picked.material.size = 11;
    picked.renderOrder = 7;
    const lowerLine = layer(focus, null, links, false);
    const lowerDots = layer(focus, null, nodes, true);
    lowerLine.material.color.set('#72cbff');
    lowerDots.material.color.copy(lowerLine.material.color);
    lowerLine.renderOrder = 5;
    lowerDots.renderOrder = 6;
    lowerDots.material.size = 6;
    highlight.add(selectedLine, selectedDots, picked, lowerLine, lowerDots);

    const mirrorFocus = new THREE.BufferAttribute(new Float32Array(3 * levels), 3);
    const mirrorLine = layer(mirrorFocus, null, links, false);
    const mirrorDots = layer(mirrorFocus, null, nodes, true);
    const mirrorPicked = layer(mirrorFocus, null, [0], true);
    mirrorLine.material.color.copy(cyan);
    mirrorDots.material.color.set('#a5ebff');
    mirrorPicked.material.color.copy(cyan);
    mirrorLine.renderOrder = 5;
    mirrorDots.renderOrder = 6;
    mirrorPicked.renderOrder = 7;
    mirrorDots.material.size = 6;
    mirrorPicked.material.size = 11;
    highlight.add(mirrorLine, mirrorDots, mirrorPicked);

    function updateMirror(current, topFloor) {
        mirrorLine.visible = mirrorDots.visible = mirrorPicked.visible = !!current;
        if (!current) return;
        const { values } = current;
        const steps = Math.min(topFloor + 1, values.length / 2);
        let n = 0;
        for (let i = 0; i < steps; i++) {
            if (place(mirrorFocus, i, i, values[2 * i], values[2 * i + 1]))
                mirrorDots.geometry.index.setX(n++, i);
        }
        mirrorFocus.needsUpdate = mirrorDots.geometry.index.needsUpdate = true;
        mirrorLine.geometry.setDrawRange(0, 2 * (steps - 1));
        mirrorDots.geometry.setDrawRange(0, n);
    }

    let persistent, reflected;
    function updateRuns({ topFloor, run, runFloor }) {
        if ((persistent?.run ?? null) !== (run ?? null)) {
            persistent?.dispose();
            persistent = run ? functionPoints(group, run, extent, compressed, far, gold) : null;
            trail.clear();
        }
        persistent?.update(topFloor, runFloor);
        const mirror = run?.mirror ?? null;
        if ((reflected?.run ?? null) !== mirror) {
            reflected?.dispose();
            reflected = mirror ? functionPoints(group, mirror, extent, compressed, far, cyan) : null;
            if (!mirror) trail.removeMirror();
        }
        reflected?.update(topFloor, runFloor);
        return mirror?.current;
    }

    // Apply visibility, spacing and selection changes to the existing trajectory buffers.
    function update(settings, selected) {
        group.scale.y = highlight.scale.y = settings.spacing;
        const { topFloor, pointFloor, run, runFloor } = settings;
        const isolated = run && runFloor != null;
        const mirror = updateRuns(settings);
        // Floor-ordered indices let us isolate a slice without rebuilding paths.
        const first = pointFloor ?? 0;
        const lastPointFloor = Math.min(pointFloor ?? topFloor, topFloor);
        const start = first > 0 ? ends[first - 1][0] : 0;
        dots.geometry.setDrawRange(start, Math.max(0, ends[lastPointFloor][0] - start));
        lines.geometry.setDrawRange(0, ends[topFloor][1]);
        lines.visible = !isolated;
        dots.visible = !isolated && settings.points;
        dots.material.opacity = selected || run ? 0.09 : 0.85;
        const dim = settings.dimConnectors || selected || run;
        lines.material.opacity = (settings.opacity / 100) * (dim ? 0.09 : 1);

        highlight.visible = !isolated && !!(selected || mirror);
        if (isolated) {
            trail.clear();
            return;
        }
        updateMirror(mirror, topFloor);
        updateSelection(selected, topFloor, run);
    }

    function updateSelection(selected, topFloor, run) {
        selectedLine.visible = selectedDots.visible = lowerLine.visible = lowerDots.visible = !!selected;
        if (!selected) {
            picked.visible = false;
            if (!run) trail.clear();
            return;
        }
        const { startFloor = 0, values } = selected;
        const steps = Math.min(topFloor - startFloor + 1, values.length / 2);
        const below = selected.id === undefined ? selected.floor - startFloor : 0;
        const inferred = Math.max(0, Math.min(steps, below));
        let n = 0;
        for (let i = 0; i < steps; i++) {
            if (place(focus, i, startFloor + i, values[2 * i], values[2 * i + 1]) && i >= below)
                selectedDots.geometry.index.setX(n++, i);
        }
        focus.needsUpdate = selectedDots.geometry.index.needsUpdate = true;
        lowerLine.geometry.setDrawRange(0, 2 * Math.max(0, Math.min(steps - 1, below)));
        lowerDots.geometry.setDrawRange(0, inferred);
        selectedLine.geometry.setDrawRange(2 * below, 2 * Math.max(0, steps - 1 - below));
        selectedDots.geometry.setDrawRange(0, n);
        picked.visible = selected.floor !== null && selected.floor < startFloor + steps;
        if (picked.visible) {
            picked.geometry.index.setX(0, selected.floor - startFloor);
            picked.geometry.index.needsUpdate = true;
        }
    }

    // Start a path at the pointer, optionally snapping the first sample to a nearby grid point.
    function sampleFloor(x, y, viewport, settings, snap, lock) {
        const floor = traceFloor(settings);
        if (floor === null) return null;
        const point = floorPoint(x, y, viewport, extent, settings.compressed, floor * settings.spacing, lock);
        if (!point) return null;
        if (snap) {
            // Only snap a direct hit. Normal pick tolerance covers the gaps
            // between samples on dense grids. Dragging always tracks the ray.
            const hit = pick(x, y, 1.5, viewport, settings);
            if (hit) {
                const i = 2 * (hit.id * levels + floor);
                return { ...hit, point: hit.floor === floor ? values.subarray(i, i + 2) : point };
            }
        }
        return { ...trace(...point, levels - floor), point, floor, startFloor: floor };
    }

    // Compare screen distances in CSS pixels. A preferred floor can only
    // win when it actually has a hit within the same tolerance.
    function pick(x, y, tolerance, { camera, width, height }, { topFloor, pointMode, priorityFloor, pointFloor }) {
        const single = pointMode && pointFloor != null;
        const first = single ? pointFloor : 0;
        const last = single ? Math.min(pointFloor, topFloor) : topFloor;
        const mvp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        mvp.multiply(group.matrixWorld);
        let best = Infinity, preferred = false, result = null;
        const p = new THREE.Vector3();
        function screenDistance(j, ax, ay, bx, by) {
            if (pointMode) {
                if (!dots.visible || clipped[j] || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return Infinity;
                return (x - bx) ** 2 + (y - by) ** 2;
            }
            if (ax === undefined) return Infinity;
            const dx = bx - ax, dy = by - ay;
            const t = THREE.MathUtils.clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
            return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
        }
        function consider(id, floor, distance) {
            const priority = pointMode && floor === priorityFloor;
            if (distance <= tolerance ** 2 && (priority !== preferred ? priority : distance < best)) {
                best = distance;
                preferred = priority;
                result = { id, floor: pointMode ? floor : null };
            }
        }
        for (const id of visible) {
            let ax, ay;
            for (let floor = first; floor <= Math.min(last, lengths[id] - 1); floor++) {
                const j = id * levels + floor;
                p.fromBufferAttribute(position, j).applyMatrix4(mvp);
                if (p.z < -1 || p.z > 1) {
                    ax = undefined;
                    continue;
                }
                const bx = (1 + p.x) * width / 2, by = (1 - p.y) * height / 2;
                const distance = screenDistance(j, ax, ay, bx, by);
                consider(id, floor, distance);
                ax = bx;
                ay = by;
            }
        }
        return result;
    }

    return { group, highlight, lengths, update, pick, sampleFloor, trail, palette, pathCount, count: visible.length };
}
