import { constant, expression } from './expression.js';
import { FunctionRun } from './function-run.js';

// Look up function controls and shared scene controls by ID.
const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('en-US');
// Show up to ten significant digits without trailing zeros.
const format = n => String(+n.toPrecision(10));

// Parse a constant expression and identify the field if evaluation fails.
function read(input, label) {
    try {
        return constant(input.value);
    } catch (e) {
        throw new Error(label + ' — ' + e.message);
    }
}

function mirrorNote(start, end, position) {
    if (start === -end && position === start) return 'The blue trace stays at Start. Try 0 for two directions.';
    if (end === 0) return 'Both traces end at 0.';
    if (start === 0) return 'Both traces use the same step.';
    return 'Blue adjusts its step to finish with gold.';
}

function runStatus(run) {
    if (run.playing) return 'Playing';
    if (run.remaining) return 'Paused';
    return run.position === run.end ? 'Complete' : 'Stopped';
}

export function functionPanel({ render, frame, trail, showPanel, mobile, updateSliders, complex }) {
    const panel = $('functionPanel');
    const dependent = $('dependent'), formula = $('formula');
    const start = $('runStart'), end = $('runEnd'), step = $('runStep'), speed = $('runSpeed');
    const floor = $('runFloor'), play = $('runPlay');
    const mirror = $('runMirror');
    let config, run = null, animation, originalTop;

    // Return the independent variable for the selected equation orientation.
    function variable() {
        return dependent.value === 'y' ? 'x' : 'y';
    }

    function updateHint() {
        const real = variable() === 'x';
        $('formulaHint').textContent = real
            ? 'Vary x (real). Try 1/2, 2x or sin(pi*x).'
            : 'Vary y (imaginary). Try 1/2 for the critical line, or cos(y).';
        ranges();
    }

    // Preview both intervals and show whether speed counts samples or pairs.
    function ranges() {
        const unit = mirror.checked ? 'pairs' : 'points';
        $('speedUnit').textContent = unit;
        speed.setAttribute('aria-label', 'Speed in ' + unit + ' per second');
        $('mirrorHint').hidden = !mirror.checked;
        if (!mirror.checked) return;
        try {
            const a = constant(start.value), b = constant(end.value);
            $('mainRange').textContent = format(a) + ' → ' + format(b);
            $('mirrorRange').textContent = format(a) + ' → ' + format(-b);
            $('mirrorNote').textContent = mirrorNote(a, b, run?.mirrorPosition ?? a);
        } catch {
            $('mainRange').textContent = $('mirrorRange').textContent = '';
            $('mirrorNote').textContent = 'Both traces start together and go to End and −End.';
        }
    }

    function sliders() {
        for (const [id, value] of [['stepSlider', Math.log10(constant(step.value))], ['speedSlider', +speed.value]]) {
            const slider = $(id);
            slider.value = value;
            slider.style.setProperty('--value', 100 * (slider.value - slider.min) / (slider.max - slider.min) + '%');
        }
        $('stepSlider').setAttribute('aria-valuetext', step.value);
    }

    // Display a validation error beside the trace controls, or clear it after a valid edit.
    function error(message = '') {
        $('runError').hidden = !message;
        $('runError').textContent = message;
    }

    // Match the editable fields, playback buttons and progress display to the current run.
    function status() {
        const active = !!run;
        dependent.disabled = formula.disabled = start.disabled = active;
        $('runRestart').disabled = $('runClear').disabled = !active;
        $('runInfo').hidden = !active;
        $('mirrorInfo').hidden = !run?.mirror;
        $('runBack').hidden = active;
        $('runTip').textContent = active
            ? 'Drag to pan. Shift + drag to orbit. Extend End to continue. Clear to change the formula or start.'
            : 'Start on floor 0. Choose a single floor to isolate its results. The initial grid and radius do not limit the trace.';
        play.textContent = 'Play';
        play.disabled = active && !run.remaining;
        if (active) {
            play.textContent = run.playing ? 'Pause' : 'Resume';
            $('runStatus').textContent = runStatus(run);
            progress();
        }
    }

    // Count skipped inputs toward progress and report them separately from plotted samples.
    function progress() {
        const { processed, count, remaining, speed, mirror } = run;
        const total = processed + remaining;
        $('runProgress').max = total;
        $('runProgress').value = processed;
        $('runEta').textContent = remaining ? Math.ceil(remaining / speed) + ' s left' : '0 s left';
        const skipped = processed - count + (mirror ? processed - mirror.count : 0);
        $('runCounts').textContent = number.format(processed) + ' / ' + number.format(total) +
            (mirror ? ' pairs' : ' samples') + (skipped ? ' · ' + number.format(skipped) + ' skipped' : '');
        reading(run, 'run');
        if (mirror) reading(mirror, 'mirror');
    }

    function reading({ current, position, variable }, prefix) {
        $(prefix + 'Position').textContent = current ? complex(current.values[0], current.values[1], 10)
            : variable + ' = ' + format(position) + ' · skipped';
        const i = floor.value === '' ? 1 : +floor.value;
        $(prefix + 'Result').textContent = 'Floor ' + i + ' · ' + (current && current.values.length > 2 * i
            ? complex(current.values[2 * i], current.values[2 * i + 1], 10) : '—');
    }

    function settings() {
        return { end: read(end, 'End'), step: read(step, 'Step'), speed: +speed.value, mirror: mirror.checked };
    }

    // Stop scheduling frames while preserving the trace and its current position.
    function pause() {
        cancelAnimationFrame(animation);
        run.playing = false;
        status();
    }

    // Apply live settings without restarting the trace. Invalid edits pause playback.
    function commit() {
        try {
            const values = settings();
            if (run) run.configure(values);
            sliders();
            error();
            if (run) status();
            return true;
        } catch (e) {
            if (run?.playing) pause();
            error(e.message);
            return false;
        }
    }

    function tick(time) {
        if (!run?.playing) return;
        const before = run.processed;
        run.tick(time, trail);
        if (before !== run.processed) frame(run.current);
        if (run.playing) {
            if (before !== run.processed) progress();
            animation = requestAnimationFrame(tick);
        } else status();
    }

    function resume() {
        run.play(performance.now());
        status();
        animation = requestAnimationFrame(tick);
    }

    function applyFloor() {
        if (!run) return;
        if (floor.value !== '' && +floor.value > +$('topFloor').value) {
            $('topFloor').value = floor.value;
            updateSliders();
        }
        render();
        progress();
    }

    // Validate the new run before replacing the current one and starting playback.
    function begin() {
        try {
            const next = new FunctionRun({
                variable: variable(), evaluate: expression(formula.value, variable()),
                start: read(start, 'Start'), ...settings(), levels: config.levels
            });
            cancelAnimationFrame(animation);
            if (!run) originalTop = $('topFloor').value;
            run = next;
            error();
            sliders();
            applyFloor();
            resume();
            if (mobile.matches) showPanel(false);
        } catch (e) {
            if (run?.playing) pause();
            error(e.message);
        }
    }

    function clear() {
        cancelAnimationFrame(animation);
        if (run) {
            $('topFloor').value = originalTop;
            updateSliders();
        }
        run = null;
        error();
        status();
        ranges();
    }

    // Leave function mode and restore the floor range from before the trace.
    function close() {
        clear();
        panel.hidden = true;
        $('traceFunction').setAttribute('aria-pressed', 'false');
        render();
    }

    function open(grid) {
        showPanel(true);
        if (!panel.hidden) return;
        config = grid;
        panel.hidden = false;
        $('traceFunction').setAttribute('aria-pressed', 'true');
        panel.reset();
        panel.scrollTop = 0;
        floor.replaceChildren(new Option('All floors', ''));
        for (let i = 0; i < grid.levels; i++) floor.add(new Option('Floor ' + i, String(i)));
        updateHint();
        status();
        commit();
        render();
        formula.select();
    }

    panel.onsubmit = e => e.preventDefault();
    dependent.onchange = updateHint;
    start.oninput = end.oninput = ranges;
    mirror.onchange = () => {
        if (run && !commit()) mirror.checked = !!run.mirror;
        ranges();
        if (run) render();
    };
    play.onclick = () => {
        if (!run) begin();
        else if (run.playing) pause();
        else if (commit() && run.remaining) resume();
    };
    $('runRestart').onclick = begin;
    $('runClear').onclick = () => { clear(); render(); };
    $('runBack').onclick = close;
    floor.onchange = applyFloor;
    $('runScale').onchange = () => render();
    $('stepSlider').oninput = e => {
        step.value = format(10 ** +e.target.value);
        commit();
    };
    $('speedSlider').oninput = e => {
        speed.value = e.target.value;
        commit();
    };
    for (const field of [end, step, speed]) field.onchange = commit;
    panel.addEventListener('keydown', e => {
        if (e.key === 'Enter' && e.target.matches('input:not([type=checkbox])')) {
            e.preventDefault();
            if (!run) begin();
            else commit();
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && run?.playing) pause();
    });

    return {
        open, close, pause,
        // The panel can be open before the first trace starts.
        get visible() { return !panel.hidden; },
        // Keep the current trace available for inspection while paused or complete.
        get run() { return run; },
        // A null floor shows all levels. Zero isolates the input values.
        get floor() { return run && floor.value !== '' ? +floor.value : null; }
    };
}
