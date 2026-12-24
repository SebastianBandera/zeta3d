import { calculate } from './orbits.js';
import { sampleSeabed } from './seabed.js';

self.onmessage = ({ data: config }) => {
    try {
        if (config.mode === 'seabed') {
            for (const tile of sampleSeabed(config))
                self.postMessage({ tile }, [tile.values.buffer, tile.balance.buffer]);
            return;
        }
        const data = calculate(config, progress => self.postMessage({ progress }));
        self.postMessage({ data }, [data.values.buffer, data.lengths.buffer, data.stops.buffer]);
    } catch (error) {
        self.postMessage({ error: error.message });
    }
};
