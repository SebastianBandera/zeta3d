import { MOUSE, Vector3, MathUtils } from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';

const directions = {
    perspective: [1, 0.35, 0.55],
    top: [0, 1, 0.00001],
    front: [0, 0, 1],
    side: [1, 0, 0]
};

const panKeys = new Map([
    ['w', [0, 1]], ['arrowup', [0, 1]],
    ['s', [0, -1]], ['arrowdown', [0, -1]],
    ['a', [-1, 0]], ['arrowleft', [-1, 0]],
    ['d', [1, 0]], ['arrowright', [1, 0]]
]);

const travelKeys = new Map([['q', -1], ['e', 1]]);

function keyboardNavigation(camera, orbit, redraw, moveAlongView) {
    const held = new Set();
    const offset = new Vector3();
    let lastTime, fast = false;

    function pan(fraction) {
        offset.set(0, 0, 0);
        for (const key of held) {
            if (!panKeys.has(key)) continue;
            const [x, y] = panKeys.get(key);
            offset.x += x;
            offset.y += y;
        }
        // Move the camera and its target together in the current view plane.
        const height = 2 * orbit.getDistance() * Math.tan(MathUtils.degToRad(camera.fov / 2));
        offset.setLength(height * fraction).applyQuaternion(camera.quaternion);
        camera.position.add(offset);
        orbit.target.add(offset);
    }

    window.addEventListener('keydown', event => {
        const key = event.key.toLowerCase();
        if (key === 'shift') fast = true;
        if (!panKeys.has(key) && !travelKeys.has(key)) return;
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
            event.target.isContentEditable || event.target.closest?.('input, select, textarea, dialog')) return;
        event.preventDefault();
        if (event.repeat || held.has(key)) return;
        if (!held.size) lastTime = performance.now();
        held.add(key);
        fast = event.shiftKey;
        // A quick tap still moves even between animation frames.
        if (travelKeys.has(key)) return moveAlongView(travelKeys.get(key), fast);
        pan(0.012);
        redraw();
    });
    window.addEventListener('keyup', event => {
        const key = event.key.toLowerCase();
        if (key === 'shift') fast = false;
        held.delete(key);
    });
    // Release held keys if focus changes before the browser delivers keyup.
    const stop = () => held.clear();
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    document.addEventListener('focusin', stop);

    // Advance held keys on each frame, capping elapsed time after a long pause.
    return time => {
        if (!held.size) return;
        const elapsed = MathUtils.clamp(time - lastTime, 0, 60);
        lastTime = time;
        pan(elapsed * 0.0004);
        let direction = 0;
        for (const [key, step] of travelKeys) if (held.has(key)) direction += step;
        if (direction) moveAlongView(direction * elapsed * 12 / 1000, fast);
        else redraw();
    };
}

// Claim a primary drag before OrbitControls only when it starts on the chosen floor.
export function floorDrag(canvas, onFloor) {
    let drag, pending;
    function sample(x, y, phase) {
        const rect = canvas.getBoundingClientRect();
        return onFloor(x - rect.left, y - rect.top, phase, drag?.lock);
    }
    function toggleLock() {
        // Anchor at the latest valid complex value, including a snapped grid point.
        if (pending) {
            cancelAnimationFrame(pending);
            move();
        }
        drag.lock = drag.lock ? null : { anchor: drag.point, axis: null };
        canvas.style.cursor = drag.lock ? 'cell' : '';
    }
    function track({ clientX: x, clientY: y }) {
        if (drag.lock?.axis === null && Math.hypot(x - drag.lastX, y - drag.lastY) < 4) return;
        drag.x = x;
        drag.y = y;
    }
    // Sample the latest pointer position once, keeping the last valid anchor on a miss.
    function move() {
        pending = null;
        if (drag.x === drag.lastX && drag.y === drag.lastY) return;
        drag.lastX = drag.x;
        drag.lastY = drag.y;
        drag.point = sample(drag.x, drag.y, 'move') ?? drag.point;
    }
    // Commit the final pointer position only on release, then end the drag and free pointer capture.
    function finish(e) {
        if (!drag || (e?.pointerId !== undefined && e.pointerId !== drag.id)) return;
        if (pending) cancelAnimationFrame(pending);
        pending = null;
        if (e?.type === 'pointerup') {
            track(e);
            move();
        }
        const { id } = drag;
        drag = null;
        canvas.style.cursor = '';
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
        onFloor(null, null, 'end');
    }
    canvas.addEventListener('pointerdown', e => {
        if (drag || !e.isPrimary || e.button !== 0 || e.pointerType === 'touch' ||
            e.altKey || e.metaKey || e.shiftKey) return;
        const point = sample(e.clientX, e.clientY, 'start');
        if (!point) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        canvas.setPointerCapture(e.pointerId);
        const { clientX: x, clientY: y } = e;
        drag = { id: e.pointerId, x, y, lastX: x, lastY: y, point };
        if (e.ctrlKey) toggleLock();
    }, true);
    window.addEventListener('keydown', e => {
        if (drag && e.key === 'Control' && !e.repeat) toggleLock();
    });
    canvas.addEventListener('pointermove', e => {
        if (drag?.id !== e.pointerId) return;
        track(e);
        // Resolve the first deliberate motion before coalescing subsequent samples.
        if (drag.lock?.axis === null) move();
        else if (!pending) pending = requestAnimationFrame(move);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'])
        canvas.addEventListener(name, finish);
    window.addEventListener('blur', finish);
    return finish;
}

// Coordinate orbit, pan, travel and floor selection on the same canvas.
export function cameraControls(camera, canvas, redraw, onPick, onFloor) {
    // OrbitControls manages the overview. The eye can travel along its sight
    // line, even through the orbit center, without moving that center.
    const overview = camera.clone();
    const orbit = new OrbitControls(overview, canvas);
    const endDrag = onFloor ? floorDrag(canvas, onFloor) : () => {};
    const orbitSpeed = 0.78;
    const back = new Vector3();
    let travel = 0, stride = 1, looking = false, floorShift = 0;
    orbit.enableZoom = false;
    orbit.mouseButtons = { LEFT: MOUSE.PAN, MIDDLE: null, RIGHT: MOUSE.ROTATE };
    orbit.rotateSpeed = orbitSpeed;
    orbit.autoRotateSpeed = 0.85;

    // Synchronize the viewing camera with the orbit, keeping the eye fixed during a right drag.
    function syncView(turnInPlace = false) {
        back.set(0, 0, 1).applyQuaternion(overview.quaternion);
        if (turnInPlace) {
            // Align the orbit with the new heading while keeping the eye fixed.
            const radius = orbit.getDistance();
            overview.position.copy(camera.position).addScaledVector(back, travel);
            orbit.target.copy(overview.position).addScaledVector(back, -radius);
        } else {
            camera.position.copy(overview.position).addScaledVector(back, -travel);
        }
        // OrbitControls reads the local matrix for panning. The renderer
        // updates only the eye, so keep the overview matrix current here.
        overview.updateMatrix();
        camera.quaternion.copy(overview.quaternion);
        camera.updateMatrixWorld();
        redraw();
    }

    // Apply a new camera frame even if the orbit reports no change.
    function updateFraming() {
        // Reset and resize must also reposition the eye during a right drag.
        const wasLooking = looking;
        looking = false;
        if (!orbit.update(0)) syncView();
        looking = wasLooking;
    }

    orbit.addEventListener('change', () => syncView(looking));
    orbit.addEventListener('end', () => {
        looking = false;
        orbit.rotateSpeed = orbitSpeed;
    });

    function moveAlongView(steps, fast) {
        travel += steps * stride * (fast ? 10 : 1);
        syncView();
    }

    canvas.addEventListener('wheel', event => {
        // Some browsers report Shift + wheel on the horizontal axis.
        const delta = event.deltaY || (event.shiftKey ? event.deltaX : 0);
        if (!orbit.enabled || event.ctrlKey || event.metaKey || !delta) return;
        event.preventDefault();
        // Wheel deltas may be expressed in pixels, lines or pages.
        let unit = 1 / 100;
        if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) unit = 1 / 3;
        if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) unit = 3;
        moveAlongView(-delta * unit, event.shiftKey);
    }, { passive: false });

    let start;
    canvas.addEventListener('pointerdown', e => {
        start = e.button === 0 && e.isPrimary ? [e.clientX, e.clientY] : null;
        if (e.button === 2 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
            looking = true;
            // About one screen pixel per drag pixel at the center of the view.
            orbit.rotateSpeed = Math.tan(MathUtils.degToRad(camera.fov / 2)) / Math.PI;
        }
    });
    canvas.addEventListener('pointermove', e => {
        if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 4) start = null;
    });
    canvas.addEventListener('pointercancel', () => { start = null; });
    canvas.addEventListener('pointerup', e => {
        if (start && e.button === 0 && Math.hypot(e.clientX - start[0], e.clientY - start[1]) <= 4) {
            const rect = canvas.getBoundingClientRect();
            onPick(e.clientX - rect.left, e.clientY - rect.top, e.pointerType === 'touch' ? 11 : 6);
        }
        start = null;
    });

    function snapshot() {
        const position = overview.position.clone(), target = orbit.target.clone();
        const saved = { travel, stride, floorShift };
        return () => {
            overview.position.copy(position);
            orbit.target.copy(target);
            ({ travel, stride, floorShift } = saved);
            updateFraming();
        };
    }

    // Frame the floor stack or the seabed bounds and set the travel speed for that scale.
    function frame(view, extent, height, spacing = 5, focusFloor = 0, bounds = null) {
        travel = 0;
        floorShift = 0;
        // A notch covers a fixed fraction of the scene, independent of depth.
        stride = Math.max(2 * extent, height) / 150;
        if (view === 'close') {
            if (bounds) {
                const { reMin, reMax, imMin, imMax } = bounds;
                orbit.target.set(MathUtils.clamp(0, reMin, reMax), -Math.min(1, height / 2),
                    -MathUtils.clamp(0, imMin, imMax));
                overview.position.copy(orbit.target).add(new Vector3(1.5, 5, 6));
                updateFraming();
                return;
            }
            // Keep the same angle and distance at the chosen starting floor.
            const scale = spacing / 5;
            orbit.target.set(-0.168, 1.9226, -1.688).multiplyScalar(scale);
            overview.position.set(1.1435, 8.9517, 6.1876).multiplyScalar(scale);
            orbit.target.y += focusFloor * spacing;
            overview.position.y += focusFloor * spacing;
            updateFraming();
            return;
        }
        const dir = bounds && view === 'perspective' ? new Vector3(-0.52, 0.73, 1).normalize()
            : new Vector3(...directions[view]).normalize();
        const halfX = bounds ? (bounds.reMax - bounds.reMin) / 2 : extent;
        const halfZ = bounds ? (bounds.imMax - bounds.imMin) / 2 : extent;
        const right = new Vector3().crossVectors(camera.up, dir).normalize();
        const up = new Vector3().crossVectors(dir, right);
        const tan = Math.tan(MathUtils.degToRad(camera.fov / 2));
        // Fit all eight corners, accounting for their different depths.
        let leftRight = 0, top = 0, bottom = 0;
        for (const x of [-halfX, halfX]) {
            for (const y of [-height / 2, height / 2]) {
                for (const z of [-halfZ, halfZ]) {
                    const corner = new Vector3(x, y, z);
                    const depth = corner.dot(dir);
                    const vertical = corner.dot(up) / (tan * 0.88);
                    leftRight = Math.max(leftRight, depth + Math.abs(corner.dot(right)) / (camera.aspect * 0.79 * tan));
                    top = Math.max(top, depth + vertical);
                    bottom = Math.max(bottom, depth - vertical);
                }
            }
        }
        // Compensate for the larger apparent size of the lower edge.
        const center = up.y > 0.05 ? (top - bottom) * 0.44 * tan / up.y : 0;
        const distance = Math.max(leftRight, (top + bottom) / 2) - center * dir.y;
        orbit.target.set(0, height / 2 + center, 0);
        if (bounds) orbit.target.set((bounds.reMin + bounds.reMax) / 2, center - height / 2,
            -(bounds.imMin + bounds.imMax) / 2);
        overview.position.copy(orbit.target).addScaledVector(dir, distance);
        updateFraming();
    }

    // Center an isolated floor and undo only that vertical shift when returning to all floors.
    function isolateFloor(elevation) {
        // Translate the orbit pivot and eye together. Preserve user pans on return.
        const dy = elevation === null ? -floorShift : elevation - orbit.target.y;
        floorShift += dy;
        overview.position.y += dy;
        orbit.target.y += dy;
        syncView();
    }

    function resize(factor) {
        overview.position.sub(orbit.target).multiplyScalar(factor).add(orbit.target);
        updateFraming();
    }

    return { orbit, frame, snapshot, resize, endDrag, isolateFloor, navigate: keyboardNavigation(overview, orbit, syncView, moveAlongView) };
}
