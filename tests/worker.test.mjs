import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults } from '../js/orbits.js';

test('worker reports progress, transfers grids and reports invalid input', async t => {
    const messages = [];
    globalThis.self = { postMessage: (data, transfers) => messages.push({ data, transfers }) };
    t.after(() => { delete globalThis.self; });
    await import('../js/calculation-worker.js');
    const config = { ...defaults, levels: 3, step: 1 };
    self.onmessage({ data: config });
    assert.ok(messages[0].data.progress > 0);
    const result = messages.pop();
    assert.equal(result.data.data.count, 1681);
    assert.equal(result.transfers.length, 3);
    messages.length = 0;
    self.onmessage({ data: { ...config, mode: 'seabed' } });
    assert.ok(messages.length > 1);
    assert.equal(messages.reduce((total, message) => total + message.data.tile.samples, 0), 1681);
    for (const { data, transfers } of messages) {
        assert.equal(data.tile.values.buffer, transfers[0]);
        assert.equal(data.tile.balance.buffer, transfers[1]);
    }
    self.onmessage({ data: { ...config, step: 0 } });
    assert.match(messages.at(-1).data.error, /step/);
});
