import { Scene } from './scene.js';
import { traceFloor } from './trajectories.js';
import { defaults, dimensions, trace } from './orbits.js';
import { extendBelow } from './preimages.js';
import { functionPanel } from './function-panel.js';
import { seabedPanel } from './seabed-panel.js';

// Look up controls by their IDs in index.html.
const $ = id => document.getElementById(id);
const panel = $('app');
const settings = $('settings');
const mobile = matchMedia('(max-width: 900px)');
const integer = new Intl.NumberFormat('en-US', { useGrouping: 'always' });
// Keep small nonzero values visible and use a typographic minus sign in readings.
const fmt = (x, digits = 5) => {
    if (x === 0) return '0';
    if (Math.abs(x) < 10 ** -digits || Math.abs(x) >= 1e5)
        return x.toExponential(3).replace('-', '−');
    return Number(x.toFixed(digits)).toString().replace('-', '−');
};
// Format a complex reading with a single sign and omit a zero imaginary part.
function complex(x, y, digits) {
    const real = fmt(x, digits);
    if (!y) return real;
    return real + (y < 0 ? ' − ' : ' + ') + fmt(Math.abs(y), digits) + 'i';
}
// Keep toggle state in aria-pressed for both styling and screen readers.
const setPressed = (id, value) => $(id).setAttribute('aria-pressed', String(value));
// Read the same toggle state that the controls expose to assistive technology.
const pressed = id => $(id).getAttribute('aria-pressed') === 'true';

let scene, data, worker, timer, functions, selected = null;
let visibleCount = 0, radius = $('radius').valueAsNumber;
const configKeys = Object.keys(defaults);

// Expand or collapse the side panel and update its disclosure button.
function showPanel(open) {
    panel.classList.toggle('closed', !open);
    $('showPanel').setAttribute('aria-expanded', String(open));
}

// Show a scene notice, or dismiss the current one when the text is empty.
function message(text = '') {
    $('notice').textContent = text;
    $('notice').hidden = !text;
}

function options() {
    return {
        functionMode: functions.visible,
        run: functions.run,
        runFloor: functions.floor,
        spacing: +$('spacing').value,
        opacity: +$('opacity').value,
        dimConnectors: $('dimConnectors').checked,
        topFloor: +$('topFloor').value,
        grid: $('grid').checked,
        critical: $('critical').checked,
        zeroLine: $('zeroLine').checked,
        oneLine: $('oneLine').checked,
        axes: $('axes').checked,
        points: $('points').checked,
        pointFloor: $('pointFloor').value === '' ? null : +$('pointFloor').value,
        pointMode: pressed('pointMode'),
        priorityFloor: $('priorityFloor').valueAsNumber,
        compressed: functions.visible ? $('runScale').value === 'compressed' : pressed('compressed'),
        filter: $('filter').checked,
        radius,
        partial: $('partial').checked
    };
}

// Match the slider fills and displayed units to the current floor settings.
function updateSliders() {
    for (const id of ['levels', 'spacing', 'opacity', 'topFloor']) {
        const el = $(id);
        const progress = (el.value - el.min) * 100 / (el.max - el.min);
        el.style.setProperty('--value', progress + '%');
        $(id === 'topFloor' ? 'floorValue' : id + 'Value').textContent = fmt(+el.value) + (id === 'opacity' ? '%' : '');
    }
}

function inspect() {
    const inspecting = selected !== null && !functions.visible;
    settings.hidden = document.querySelector('.panel-foot').hidden = inspecting || functions.visible;
    $('inspector').hidden = !inspecting;
    const heading = $('panelTitle');
    heading.querySelector('use').setAttribute('href', inspecting || functions.visible ? '#i-path' : '#i-sliders');
    const title = inspecting ? 'Path' : 'Controls';
    heading.lastChild.textContent = functions.visible ? 'Trace a function' : title;
    if (!inspecting) return;
    const { values, stop, floor, id, startFloor = 0 } = selected;
    const customAbove = id === undefined && floor > 0;
    const offset = customAbove ? 2 * (floor - startFloor) : 0;
    $('valueTitle').textContent = customAbove ? 'Selected value' : 'Starting value';
    const initial = $('initial');
    initial.textContent = complex(values[offset], values[offset + 1], 10);
    initial.classList.toggle('precise', id === undefined);
    $('pickedFloor').hidden = floor === null;
    const prefix = id === undefined ? 'Custom path · ' : '';
    $('pickedFloor').textContent = floor === null ? '' : prefix + 'Selected floor ' + floor;
    describePath(customAbove, offset, startFloor, stop);
    showReadings(values, startFloor, floor, offset);
}

function describePath(customAbove, offset, startFloor, stop) {
    const lower = $('lowerInfo');
    lower.hidden = !customAbove;
    if (customAbove) {
        lower.textContent = offset ? 'Blue shows one possible path below. Other starting values may lead here.' : '';
        if (startFloor > 0)
            lower.textContent += (offset ? ' ' : '') + 'No previous value was verified below floor ' + startFloor + '.';
    }
    const reasons = ['', 'The path stops at the pole of ζ.', 'The calculation reached its numerical limit.', 'Insufficient precision to continue near 1.'];
    $('reason').textContent = reasons[stop];
    $('reason').hidden = !stop;
}

function showReadings(values, startFloor, floor, offset) {
    const table = $('readings');
    while (table.rows.length > values.length / 2) table.deleteRow(-1);
    for (let i = 0; i < values.length / 2; i++) {
        const row = table.rows[i] ?? table.insertRow();
        if (!row.cells.length) {
            row.insertCell();
            row.insertCell();
            row.insertCell();
        }
        const a = values[2 * i], b = values[2 * i + 1];
        row.cells[0].textContent = startFloor + i;
        row.classList.toggle('inferred', i * 2 < offset);
        row.classList.toggle('dim', startFloor + i > +$('topFloor').value);
        if (startFloor + i === floor) row.setAttribute('aria-current', 'true');
        else row.removeAttribute('aria-current');
        const value = row.cells[1];
        value.textContent = complex(a, b);
        value.title = complex(a, b, 13);
        row.cells[2].textContent = fmt(Math.hypot(a, b), 4);
    }
}

function moveSelection(hit) {
    if (selected?.floor === hit.floor) {
        // Keep the fading trail on the forward part, starting at the pointer.
        const values = selected.values.subarray(2 * (hit.floor - (selected.startFloor ?? 0)));
        if (values[0] === hit.values[0] && values[1] === hit.values[1]) return;
        scene.paths.trail.add(values, hit.floor);
    }
    selected = extendBelow(hit, selected);
    scene.paths.update(scene.options, selected);
    scene.draw();
    inspect();
}

// Use stored paths for grid hits and infer earlier floors only for custom selections.
function select(hit, phase) {
    if (!data) return;
    if (phase === 'end') {
        if (selected) showPanel(true);
        return;
    }
    if (phase === 'start') rotation(false);
    if (phase === 'move') return moveSelection(hit);
    if (hit?.id !== undefined) {
        const { id } = hit;
        const first = 2 * id * data.config.levels;
        const values = data.values.subarray(first, first + 2 * data.lengths[id]);
        selected = { ...hit, values, stop: data.stops[id] };
    } else selected = extendBelow(hit);
    if (selected !== null) {
        // Opening a collapsed panel changes the projection under the cursor.
        if (!phase) showPanel(true);
        $('inspector').scrollTop = 0;
    } else if (mobile.matches) showPanel(false);
    render();
}

function fitLegendLabels() {
    const mid = $('mid');
    const bounds = mid.getBoundingClientRect();
    if (!bounds.width) return;
    const overlap = bounds.left < $('low').getBoundingClientRect().right + 3 ||
        bounds.right > $('high').getBoundingClientRect().left - 3;
    mid.style.visibility = overlap ? 'hidden' : 'visible';
}

function selectionHint(opt) {
    if (selected || opt.functionMode) return '';
    if (!visibleCount) return 'No paths fit inside this radius. Increase the radius or show partial paths.';
    if (opt.points && opt.pointFloor > opt.topFloor) return 'Raise Top floor to ' + opt.pointFloor + ' to see the selected points.';
    if (!opt.points && (!opt.topFloor || !scene.paths.pathCount)) return 'Turn on Points to see the base, or adjust the floor and radius.';
    return '';
}

// Refresh the scene and inspector, rebuilding path geometry on request or when the scale changes.
function render(rebuild = false) {
    if (!data) return;
    const opt = options();
    const floor = traceFloor(opt);
    const free = floor !== null && !opt.functionMode;
    $('selectHint').hidden = opt.functionMode;
    document.querySelector('.legend').hidden = opt.runFloor !== null;
    $('pointFloorRow').hidden = !opt.points;
    $('priorityRow').hidden = !opt.pointMode;
    $('priorityFloor').disabled = $('priorityRow').hidden;
    const hint = $('floorHint');
    hint.hidden = !opt.pointMode;
    const focus = $('focusFloor');
    focus.hidden = !free || floor === 0;
    if (!focus.hidden) focus.querySelector('span').textContent = 'Focus floor ' + floor;
    if (free) {
        hint.textContent = 'Click or drag anywhere on floor ' + floor + ' to trace a path. Tap Ctrl to fix Re or Im at the nearest multiple of 0.5. Hold Alt and drag to pan.';
    } else if (opt.priorityFloor > opt.topFloor) {
        hint.textContent = 'Raise Top floor to ' + opt.priorityFloor + ' to trace on that floor.';
    } else {
        hint.textContent = 'Pick the nearest visible point, or enter a priority floor to trace between points.';
    }
    $('scene').classList.toggle('free', free);
    $('panHint').textContent = free ? 'Pan with Alt + left drag' : 'Pan with left drag';
    if (rebuild || scene.options?.compressed !== opt.compressed) {
        visibleCount = scene.setData(data, opt);
        $('total').textContent = integer.format(data.count) + ' starting points';
        const { imMin, imMax } = data.config;
        const { gradient, middle, middlePosition } = scene.paths.palette;
        document.querySelector('.spectrum').style.setProperty('--colors', gradient);
        $('low').textContent = fmt(imMin);
        $('mid').textContent = fmt(middle);
        $('mid').style.left = middlePosition;
        $('high').textContent = fmt(imMax);
        fitLegendLabels();
    }
    message(selectionHint(opt));
    scene.update(opt, opt.run ? opt.run.current : selected);
    inspect();
}

function createWorker() {
    return new Worker(new URL('./calculation-worker.js', import.meta.url), { type: 'module' });
}

// Cancel pending grid work while keeping the last completed result available.
function cancel() {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    $('loading').hidden = true;
    $('seabedMode').disabled = $('trace').disabled = $('traceFunction').disabled = !data;
}

// Validate the grid before scheduling a worker. Rapid edits replace pending calculations.
function calculate(delay = 0, reset = false) {
    cancel();
    const config = Object.fromEntries(configKeys.map(key => [key, +$(key).value]));
    config.criticalOnly = $('criticalOnly').checked;
    const error = $('configError');
    try {
        if (configKeys.some(key => !$(key).value)) throw new Error('Fill in all grid limits.');
        dimensions(config);
        error.hidden = true;
    } catch (e) {
        error.textContent = e.message + (data ? ' The previous grid is still displayed.' : '');
        error.hidden = false;
        settings.querySelector('details').open = true;
        return;
    }
    $('seabedMode').disabled = $('trace').disabled = $('traceFunction').disabled = true;
    timer = setTimeout(() => {
        const status = $('loading');
        status.hidden = false;
        status.value = 0.02;
        worker = createWorker();
        worker.onerror = () => {
            cancel();
            message('Could not calculate the grid. Check that the browser allows workers and reload the page.');
        };
        worker.onmessage = event => {
            const result = event.data;
            if (result.progress !== undefined) {
                status.value = result.progress;
                return;
            }
            if (result.error) {
                cancel();
                return message(result.error);
            }
            const initial = !data;
            const top = $('topFloor');
            // Keep a partial view, but follow the last floor when showing all.
            const showAll = initial || reset || top.value === top.max;
            data = result.data;
            cancel();
            selected = null;
            $('priorityFloor').max = config.levels - 1;
            if ($('priorityFloor').valueAsNumber >= config.levels) $('priorityFloor').value = config.levels - 1;
            const floor = $('pointFloor');
            if (floor.length !== config.levels + 1) {
                const previous = floor.value;
                floor.length = 1;
                for (let i = 0; i < config.levels; i++) floor.add(new Option('Floor ' + i, String(i)));
                floor.value = +previous < config.levels ? previous : '';
            }
            if (initial || reset) {
                floor.value = '';
                $('priorityFloor').value = '0';
            }
            top.max = config.levels - 1;
            if (showAll) top.value = top.max;
            updateSliders();
            render(true);
            if (reset) view();
            else if (initial) scene.frame($('view').value);
        };
        worker.postMessage(config);
    }, delay);
}

function filterState() {
    $('radius').disabled = $('partial').disabled = !$('filter').checked;
}

// Keep automatic camera rotation and its toolbar toggle in sync.
function rotation(enabled) {
    scene.controls.orbit.autoRotate = enabled;
    setPressed('autorotate', enabled);
    scene.draw();
}

function cameraLabel(name) {
    $('view').value = name;
    $('viewLabel').textContent = $('view').selectedOptions[0].textContent;
}

// Apply a camera preset and allow extra space for traces beyond the initial grid.
function view(name = scene.seabed ? 'perspective' : 'close', focusFloor = 0) {
    cameraLabel(name);
    rotation(false);
    if (scene.seabed) return scene.frame(name);
    let extra = 0;
    if (functions.run && !functions.floor)
        extra = Math.max(Math.abs(functions.run.start), Math.abs(functions.run.end), Math.abs(functions.run.position));
    if (selected && selected.id === undefined) {
        const prefix = selected.floor - (selected.startFloor ?? 0);
        for (let i = 0; i < 2 * (prefix + 1); i++) extra = Math.max(extra, Math.abs(selected.values[i]));
    }
    scene.frame(name, extra, focusFloor);
}

// Switch the scale buttons and their explanation together.
function setScale(compressed) {
    setPressed('compressed', compressed);
    setPressed('linear', !compressed);
    $('scaleHint').textContent = compressed
        ? 'A logarithmic scale spreads out points near zero and brings distant points closer.'
        : 'Equal steps on either axis cover equal distances. Each grid square is 1 × 1.';
}

// Keep selection modes mutually exclusive and show the dots needed for point picking.
function pointSelection(enabled) {
    setPressed('pointMode', enabled);
    setPressed('connectorMode', !enabled);
    if (enabled) $('points').checked = true;
}

function traceNumber(event) {
    event.preventDefault();
    if (!data) return;
    const x = $('traceReal').valueAsNumber, y = $('traceImag').valueAsNumber;
    const path = trace(x, y, data.config.levels);
    $('numberDialog').close();
    if (functions.visible) functions.close();
    select({ ...path, floor: 0 });
}

function connectModes() {
    const seabed = seabedPanel({ scene, createWorker, showPanel, view, fmt, complex });
    const canvasLabel = $('scene').getAttribute('aria-label');
    let restore;
    function mode(active) {
        panel.classList.toggle('seabed', active);
        setPressed('floorsMode', !active);
        setPressed('seabedMode', active);
        $('scene').setAttribute('aria-label', active ? 'Zeta magnitude seabed. Click a sample to inspect its depth.' : canvasLabel);
        $('loading').setAttribute('aria-label', active ? 'Calculating seabed' : 'Calculating paths');
    }
    $('seabedMode').onclick = () => {
        if (!data || scene.seabed) return;
        scene.controls.endDrag();
        if (functions.run?.playing) functions.pause();
        const camera = scene.controls.snapshot();
        const name = $('view').value, rotating = pressed('autorotate');
        const open = !panel.classList.contains('closed'), notice = $('notice').textContent;
        restore = () => {
            cameraLabel(name);
            camera();
            rotation(rotating);
            showPanel(open);
            message(notice);
        };
        mode(true);
        message();
        $('panelTitle').querySelector('use').setAttribute('href', '#i-layers');
        $('panelTitle').lastChild.textContent = ' Seabed';
        $('scene').classList.remove('free');
        $('panHint').textContent = 'Pan with left drag';
        $('selectHint').hidden = false;
        showPanel(!mobile.matches);
        seabed.open();
    };
    $('floorsMode').onclick = () => {
        if (!scene.seabed) return;
        seabed.close();
        mode(false);
        $('total').textContent = integer.format(data.count) + ' starting points';
        render();
        restore();
    };
}

function escapeSelection() {
    if (scene.seabed) {
        if (scene.seabed.selection) scene.seabed.select(null);
        else if (mobile.matches) showPanel(false);
        return;
    }
    scene.controls.endDrag();
    if (functions.run?.playing) functions.pause();
    else if (functions.visible && !functions.run) functions.close();
    else if (selected !== null) select(null);
    else if (mobile.matches) showPanel(false);
}

function connect() {
    connectModes();
    functions = functionPanel({
        render, showPanel, mobile, updateSliders, complex,
        trail(previous, mirror) {
            if (functions.floor === null) scene.paths.trail.add(previous?.values, 0, performance.now(), mirror?.values);
        },
        frame(current) {
            scene.paths.update(scene.options, current);
            scene.draw();
        }
    });
    $('traceFunction').onclick = () => {
        if (!data) return;
        scene.controls.endDrag();
        selected = null;
        rotation(false);
        functions.open(data.config);
    };
    $('oneLine').checked = false;
    pointSelection(true);
    $('connectorMode').onclick = () => { pointSelection(false); render(); };
    $('pointMode').onclick = () => { pointSelection(true); render(); };
    $('focusFloor').onclick = () => {
        const floor = traceFloor(scene.options);
        if (floor === null) return;
        view('close', floor);
        if (mobile.matches) showPanel(false);
    };
    $('priorityFloor').onchange = () => {
        const input = $('priorityFloor');
        if (!input.validity.valid) {
            input.value = Math.max(0, Math.min(+input.max, Math.round(input.valueAsNumber)));
            render();
        }
    };
    $('trace').onclick = () => {
        if (functions.run?.playing) functions.pause();
        $('numberDialog').showModal();
        $('traceReal').select();
    };
    $('traceForm').onsubmit = traceNumber;
    $('closeNumber').onclick = () => $('numberDialog').close();
    showPanel(!mobile.matches);
    mobile.addEventListener('change', () => showPanel(!mobile.matches));
    $('hidePanel').onclick = $('scrim').onclick = () => showPanel(false);
    $('showPanel').onclick = () => showPanel(true);
    $('help').onclick = () => $('guide').showModal();
    $('closeHelp').onclick = () => $('guide').close();
    $('guide').addEventListener('click', e => {
        if (e.target === $('guide')) $('guide').close();
    });
    $('fullscreen').hidden = !document.fullscreenEnabled;
    $('fullscreen').onclick = async () => {
        try {
            if (document.fullscreenElement) await document.exitFullscreen();
            else await document.documentElement.requestFullscreen();
        } catch {
            message('This browser does not allow full screen mode.');
        }
    };
    document.addEventListener('fullscreenchange', () => {
        const btn = $('fullscreen');
        btn.querySelector('use').setAttribute('href', document.fullscreenElement ? '#i-shrink' : '#i-expand');
        btn.title = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
        btn.setAttribute('aria-label', btn.title);
    });
    $('deselect').onclick = $('back').onclick = () => select(null);
    $('view').onchange = e => view(e.target.value);
    $('home').onclick = () => view();
    $('autorotate').onclick = () => rotation(!pressed('autorotate'));
    setScale(false);
    $('linear').onclick = () => { setScale(false); render(true); };
    $('compressed').onclick = () => { setScale(true); render(true); };
    $('topFloor').oninput = () => {
        if (functions.floor !== null && +$('topFloor').value < functions.floor)
            $('topFloor').value = functions.floor;
        updateSliders();
        render();
    };
    settings.onsubmit = e => e.preventDefault();
    settings.oninput = ({ target: { id } }) => {
        updateSliders();
        if (configKeys.includes(id)) return calculate(180);
        if (id === 'criticalOnly') return calculate();
        if (id === 'critical') {
            $('criticalRow').hidden = !$('critical').checked;
            if (!$('critical').checked && $('criticalOnly').checked) {
                $('criticalOnly').checked = false;
                return calculate();
            }
        }
        if (id === 'points' && !$('points').checked) pointSelection(false);
        if (id === 'radius') {
            if (!$('radius').checkValidity()) return;
            radius = +$('radius').value;
        }
        if (id === 'filter') filterState();
        render(['filter', 'partial', 'radius'].includes(id));
    };
    $('radius').onchange = () => $('radius').reportValidity();
    $('reset').onclick = () => {
        settings.reset();
        $('criticalRow').hidden = true;
        pointSelection(true);
        radius = +$('radius').value;
        filterState();
        setScale(false);
        calculate(0, true);
    };
    document.addEventListener('keydown', e => {
        if ($('guide').open || $('numberDialog').open || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === 'Escape') escapeSelection();
        else if (e.key.toLowerCase() === 'r' && !e.target.matches('input, select')) view();
    });
}

try {
    new ResizeObserver(fitLegendLabels).observe(document.querySelector('.ticks'));
    scene = new Scene($('scene'), $('labels'), select);
    connect();
    updateSliders();
    calculate();
} catch (error) {
    message('Could not start the 3D view. Check that WebGL 2 and graphics acceleration are available.');
    console.error(error);
}
