import { trace } from './orbits.js';
import { supported } from './zeta.js';

const valueLimit = 500000;

// Count the endpoint once, even if the final step is shorter than the others.
function stepsBetween(distance, step) {
    const n = distance / step;
    if (!Number.isFinite(n)) return Infinity;
    return Math.max(1, Math.ceil(n - 8 * Number.EPSILON * Math.max(1, n)));
}

class Samples {
    constructor(variable, evaluate, levels, capacity) {
        this.variable = variable;
        this.evaluate = evaluate;
        this.levels = levels;
        this.capacity = capacity;
        this.count = this.processed = 0;
        this.values = new Float64Array(2 * levels * capacity);
        this.lengths = new Uint8Array(capacity);
    }

    // Count every attempted input, but only append a path for supported coordinates.
    sample(position) {
        this.position = position;
        this.processed++;
        const result = this.evaluate(position);
        const x = this.variable === 'x' ? position : result;
        const y = this.variable === 'y' ? position : result;
        this.current = null;
        if (!supported(x, y)) return;
        const path = trace(x, y, this.levels, this.values, 2 * this.count * this.levels);
        this.lengths[this.count++] = path.values.length / 2;
        this.current = { ...path, floor: 0 };
    }
}

// Advance a trace and its optional mirror on the same clock and sample budget.
export class FunctionRun extends Samples {
    constructor({ variable, evaluate, start, end, step, speed, levels, mirror = false }) {
        if (!Number.isFinite(start) || start === end) throw new Error('Choose distinct start and end values.');
        super(variable, evaluate, levels, Math.floor(valueLimit / levels));
        this.direction = Math.sign(end - start);
        this.start = this.origin = this.position = start;
        this.index = 0;
        this.playing = false;
        this.credit = 0;
        // Remember the paired inputs even while hidden, including any changes of End.
        this.mirrorInputs = new Float64Array(Math.floor(this.capacity / 2));
        this.mirrorInputs[0] = this.mirrorPosition = start;
        this.mirror = null;
        this.configure({ end, step, speed, mirror });
        this.sample(start);
        this.mirror?.sample(start);
    }

    validate(end, step, speed, mirror) {
        if (!Number.isFinite(end)) throw new Error('Enter a finite end value.');
        if (!(step > 0 && Number.isFinite(step))) throw new Error('Step must be positive.');
        if (!(speed >= 0.01 && speed <= 1000)) throw new Error('Choose a speed from 0.01 to 1,000 points/s.');
        const distance = (end - this.position) * this.direction;
        const remaining = distance > 0 ? stepsBetween(distance, step) : 0;
        const reserved = this.processed ? 0 : 1;
        const available = mirror ? this.mirrorInputs.length - Math.max(1, this.processed)
            : this.capacity - this.count - reserved;
        if (remaining > available) {
            throw new Error('Limit of 500,000 values across all floors' + (mirror ? ' and both traces. ' : '. ') +
                (available > 0 ? 'Increase Step to at least ' + (distance / available) + ' or shorten End.' : 'Clear the trace to start again.'));
        }
        if (remaining && this.position + this.direction * step === this.position)
            throw new Error('The step is too small at this position.');
        return remaining;
    }

    // Apply edits at the current position and replay past inputs when enabling the mirror.
    configure({ end, step, speed, mirror = !!this.mirror }) {
        const remaining = this.validate(end, step, speed, mirror);
        // Keep a fixed origin for each stretch to avoid accumulated additions.
        if (end !== this.end || step !== this.step) {
            this.origin = this.position;
            this.mirrorOrigin = this.mirrorPosition;
            this.index = 0;
            this.remaining = remaining;
        }
        if (mirror && !this.mirror) {
            this.mirror = new Samples(this.variable, this.evaluate, this.levels, this.mirrorInputs.length);
            for (let i = 0; i < this.processed; i++) this.mirror.sample(this.mirrorInputs[i]);
        } else if (!mirror) this.mirror = null;
        this.end = end;
        this.step = step;
        this.speed = speed;
        if (!this.remaining) this.playing = false;
    }

    // Reset the clock on resume so the next frame excludes time spent paused.
    play(now) {
        this.playing = this.remaining > 0;
        this.lastTime = now;
    }

    pairedPosition(next) {
        if (this.mirrorOrigin === -this.origin) return -next;
        if (!this.remaining) return -this.end;
        // Same fraction of each interval, including a shorter final step.
        const fraction = (next - this.origin) / (this.end - this.origin);
        return this.mirrorOrigin + fraction * (-this.end - this.mirrorOrigin);
    }

    // Convert elapsed milliseconds into samples, passing each previous path to the fading trail.
    tick(now, onPrevious) {
        if (!this.playing) return;
        this.credit += Math.max(0, now - this.lastTime) * this.speed / 1000;
        this.lastTime = now;
        // Bound work per frame without skipping sample positions on slower devices.
        const batch = Math.min(64, Math.floor(this.credit), this.remaining);
        for (let i = 0; i < batch; i++) {
            onPrevious?.(this.current, this.mirror?.current);
            this.index++;
            this.remaining--;
            this.credit--;
            const next = this.remaining ? this.origin + this.direction * this.index * this.step : this.end;
            this.mirrorPosition = this.pairedPosition(next);
            if (this.processed < this.mirrorInputs.length) this.mirrorInputs[this.processed] = this.mirrorPosition;
            this.sample(next);
            this.mirror?.sample(this.mirrorPosition);
        }
        if (!this.remaining) {
            this.playing = false;
            this.credit = 0;
        }
    }
}
