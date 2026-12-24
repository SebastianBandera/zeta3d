import { seabedDefaults, seabedDimensions, depth } from './seabed.js';
import { SeabedSurface, colors } from './seabed-surface.js';
import { componentColors } from './seabed-terrain.js';
import { evaluateZeta } from './zeta.js';

// Look up Seabed controls and shared status elements by ID.
const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('en-US');
const bounds = { reMin: 'bedReMin', reMax: 'bedReMax', imMin: 'bedImMin', imMax: 'bedImMax' };
const gridKey = 'zeta3d.seabed.grid';
const palettes = {
    depth: { mode: 0 },
    absolute: { mode: 1, real: '|Re|', imaginary: '|Im|', measure: Math.abs },
    signed: { mode: 2, real: 'Re', imaginary: 'Im', measure: x => x }
};

function savedGrid() {
    try {
        const grid = JSON.parse(localStorage.getItem(gridKey));
        if (!Number.isFinite(grid?.step)) return seabedDefaults;
        seabedDimensions(grid);
        return grid;
    } catch {
        return seabedDefaults;
    }
}

export function seabedPanel({ scene, createWorker, showPanel, view, fmt, complex }) {
    const panel = $('seabedPanel'), progress = $('bedProgress');
    const labels = { re: $('bedRe'), im: $('bedIm'), level: $('bedLevel') };
    const queue = [];
    let grid;
    let worker, timer, frame, factor = 1, limit = 10;

    // Stop sampling and discard queued tiles so they cannot appear in a later grid.
    function cancel() {
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        frame = null;
        queue.length = 0;
        worker?.terminate();
        worker = null;
        $('loading').hidden = true;
    }

    // Reveal the grid settings on error so the invalid bounds or step can be corrected.
    function error(message) {
        $('bedError').textContent = message;
        $('bedError').hidden = !message;
        if (message) panel.querySelector('details').open = true;
    }

    function updateCount() {
        const count = number.format(progress.value), total = number.format(progress.max);
        $('bedCount').textContent = count + ' / ' + total + ' samples';
        $('total').textContent = count + ' samples';
        $('loading').value = progress.position;
    }

    function flush() {
        frame = null;
        const until = performance.now() + 6;
        let samples = 0;
        do {
            const tile = queue.shift();
            scene.seabed.add(tile);
            samples += tile.samples;
        } while (queue.length && performance.now() < until);
        progress.value += samples;
        updateCount();
        scene.draw();
        if (progress.value === progress.max) cancel();
        else if (queue.length) frame = requestAnimationFrame(flush);
    }

    function calculate(config) {
        const task = worker = createWorker();
        function fail(message) {
            if (worker !== task) return;
            cancel();
            error(message);
        }
        task.onerror = () => fail('Could not calculate the seabed. Check worker support and reload.');
        task.onmessage = ({ data }) => {
            if (worker !== task) return;
            if (data.error) return fail(data.error);
            queue.push(data.tile);
            frame ??= requestAnimationFrame(flush);
        };
        task.postMessage({ mode: 'seabed', ...config });
    }

    function comparison(a, b) {
        const { mode, real, imaginary, measure } = palettes[$('bedPalette').value];
        $('bedComparison').hidden = !mode;
        if (!mode) return;
        const sign = Math.sign(measure(a) - measure(b));
        $('bedRelation').textContent = real + [' < ', ' = ', ' > '][sign + 1] + imaginary;
    }

    // Refresh the selected sample, showing both true depth and the depth drawn after clipping.
    function reading(sample) {
        $('bedReading').hidden = !sample;
        if (!sample) return;
        const { re, im, magnitude } = sample;
        const [a, b] = sample.value;
        $('bedZeroDetails').hidden = !sample.number;
        if (sample.number) {
            $('bedZeroType').textContent = sample.trivial ? 'Trivial zero' : 'Non-trivial zero';
            $('bedZeroNumber').textContent = sample.number;
        }
        $('bedReal').textContent = fmt(re, 10);
        $('bedImag').textContent = fmt(im, sample.number ? 12 : 10);
        $('bedZeta').textContent = complex(a, b, 10);
        comparison(a, b);
        $('bedMagnitude').textContent = fmt(magnitude, 10);
        $('bedDepth').textContent = fmt(magnitude * factor, 10) + ' m';
        $('bedVisible').textContent = fmt(depth(magnitude, factor, limit), 10) + ' m';
        $('bedClipped').hidden = magnitude * factor <= limit;
    }

    function pick(sample) {
        if (sample) sample.value = sample.number ? [0, 0] : evaluateZeta(sample.re, sample.im).value;
        reading(sample);
        if (sample) {
            showPanel(true);
            $('bedReading').scrollIntoView({ block: 'nearest' });
        }
        scene.draw();
    }

    function terrain() {
        const { terrain, buoys } = scene.seabed;
        const angle = +$('bedLight').value, relief = $('bedRelief').checked;
        $('bedLight').disabled = !relief;
        $('bedLight').style.setProperty('--value', angle / 3.6 + '%');
        $('bedAngle').textContent = angle + '°';
        terrain.light(relief, angle);
        const markers = $('bedBuoys').checked;
        $('bedTrivial').disabled = $('bedNontrivial').disabled = !markers;
        buoys.show(markers && $('bedTrivial').checked, markers && $('bedNontrivial').checked);
        let valid = true;
        function spacing(toggle, field, uniform) {
            const input = $(field);
            input.disabled = !$(toggle).checked;
            if (input.disabled) uniform.value = 0;
            else if (input.valueAsNumber > 0) uniform.value = input.valueAsNumber;
            else valid = false;
        }
        spacing('bedContours', 'bedInterval', terrain.uniforms.contourStep);
        spacing('bedDrape', 'bedDrapeStep', terrain.uniforms.gridStep);
        $('terrainError').hidden = valid;
        scene.draw();
    }

    function guides() {
        const guides = scene.seabed.guides;
        guides.grid.visible = $('bedGrid').checked;
        guides.axes.visible = $('bedAxes').checked;
        guides.critical.visible = $('bedCritical').checked;
        scene.draw();
    }

    function legend() {
        const { mode, real, imaginary } = palettes[$('bedPalette').value];
        $('bedPaletteHint').hidden = !mode;
        $('bedLegendTitle').textContent = mode ? 'ζ(s)' : 'Depth (m)';
        $('bedLow').textContent = mode ? real : '0';
        $('bedMid').textContent = mode ? 'Equal' : fmt(limit / 2);
        $('bedHigh').textContent = mode ? imaginary : fmt(limit) + '+';
        const gradient = mode ? componentColors : colors;
        $('bedLegend').querySelector('.spectrum').style.setProperty('--colors', gradient.join(', '));
    }

    function setPalette() {
        const { terrain, selection } = scene.seabed;
        terrain.uniforms.paletteMode.value = palettes[$('bedPalette').value].mode;
        legend();
        if (selection) comparison(...selection.value);
        scene.draw();
    }

    function reshape() {
        const scale = $('bedFactor').valueAsNumber, max = $('bedLimit').valueAsNumber;
        const valid = scale > 0 && max > 0 && max <= 100000;
        $('depthError').hidden = valid;
        if (!valid) {
            $('depthError').textContent = 'Use positive values and a maximum depth up to 100,000 m.';
            return;
        }
        factor = scale;
        limit = max;
        legend();
        scene.seabed.reshape(factor, limit);
        reading(scene.seabed.selection);
        scene.draw();
    }

    function rebuild(edited = false) {
        const config = { step: $('bedStep').valueAsNumber };
        for (const [key, id] of Object.entries(bounds)) config[key] = $(id).valueAsNumber;
        let dimensions;
        try {
            dimensions = seabedDimensions(config);
        } catch (e) {
            return error(e.message + ' The previous grid is still displayed.');
        }
        if (edited) {
            grid = config;
            try {
                localStorage.setItem(gridKey, JSON.stringify(grid));
            } catch {
                // Keep the last valid grid in memory when storage is unavailable.
            }
        }
        error('');
        cancel();
        const previous = scene.seabed?.config;
        scene.seabed?.dispose();
        scene.seabed = new SeabedSurface(config, factor, limit, pick, labels);
        reading(null);
        setPalette();
        guides();
        terrain();
        if (!previous || Object.keys(bounds).some(key => previous[key] !== config[key]))
            view('perspective');
        progress.max = dimensions.count;
        progress.value = 0;
        updateCount();
        $('loading').hidden = false;
        timer = setTimeout(() => calculate(config), edited ? 200 : 0);
    }

    function open() {
        grid ??= savedGrid();
        panel.reset();
        panel.hidden = false;
        panel.scrollTop = 0;
        for (const [key, id] of Object.entries(bounds)) $(id).value = grid[key];
        $('bedStep').value = grid.step;
        factor = 1;
        limit = 10;
        $('depthError').hidden = true;
        rebuild();
    }

    function close() {
        cancel();
        scene.seabed.dispose();
        scene.seabed = null;
        panel.hidden = true;
    }

    panel.onsubmit = e => e.preventDefault();
    panel.oninput = ({ target }) => {
        if (target.id === 'bedPalette') setPalette();
        else if (target.closest('#terrain, #zeroMarkers')) terrain();
        else if (target.type === 'checkbox') guides();
        else if (target.id === 'bedFactor' || target.id === 'bedLimit') reshape();
        else rebuild(true);
    };
    $('bedClear').onclick = () => scene.seabed.select(null);
    return { open, close };
}
