const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

function serve(root) {
    return http.createServer((req, res) => {
        const file = new URL(req.url, 'http://localhost').pathname;
        const type = { '.css': 'text/css', '.js': 'text/javascript', '.html': 'text/html',
            '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }[path.extname(file)];
        if (!type || !/^[/a-zA-Z0-9_.-]+$/.test(file) || file.includes('..')) {
            res.writeHead(404);
            return res.end();
        }
        res.setHeader('Content-Type', type);
        fs.createReadStream(root + file).on('error', () => res.end()).pipe(res);
    });
}

exports.exercise = async function exercise(root, output) {
    const server = serve(root);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] });
    let stage = 'load';
    try {
        const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
        page.setDefaultTimeout(15000);
        let errors = 0;
        page.on('pageerror', () => errors++);
        // Activate a control by its stable ID so changes to the label do not affect the test.
        const click = id => page.click('#' + id);
        // Commit the field on blur, as when tabbing to the next control.
        const change = async (id, value) => {
            await page.fill('#' + id, String(value));
            await page.press('#' + id, 'Tab');
        };
        // Select by option value and trigger the same change event as a menu choice.
        const select = (id, value) => page.selectOption('#' + id, value);
        // Wait for grid calculation to finish before interacting with the scene.
        const enabled = () => page.waitForFunction(() => !document.querySelector('#seabedMode').disabled);
        const done = () => page.waitForFunction(() => document.querySelector('#bedProgress').position === 1);
        // Wait for fonts and a rendered frame, then move the pointer off the controls before capture.
        const capture = async name => {
            await page.evaluate(() => document.fonts.ready);
            await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            await page.mouse.move(2, 2);
            await page.screenshot({ path: output + '/' + name + '.png', animations: 'disabled' });
        };
        await page.goto('http://127.0.0.1:' + server.address().port + '/index.html');
        await enabled();
        await capture('floors');
        stage = 'floors';
        await change('reMin', -5);
        await change('reMax', 5);
        await select('step', '1');
        await enabled();
        await click('connectorMode');
        await click('pointMode');
        await select('view', 'top');
        await page.mouse.move(450, 420);
        await page.keyboard.down('Control');
        await page.mouse.down();
        await page.mouse.move(490, 422, { steps: 3 });
        await page.mouse.up();
        await page.keyboard.up('Control');
        await page.keyboard.press('Escape');
        await click('trace');
        await change('traceReal', 0.5);
        await page.fill('#traceImag', '14');
        await page.press('#traceImag', 'Enter');
        await page.waitForSelector('#inspector');
        await capture('path');
        await click('back');
        await change('priorityFloor', 1);
        await click('focusFloor');
        await click('compressed');
        await click('linear');
        await click('help');
        await click('closeHelp');
        await click('home');
        stage = 'function';
        await click('traceFunction');
        await change('runEnd', 0.1);
        await change('runStep', 0.01);
        await click('runPlay');
        await page.waitForFunction(() => document.querySelector('#runStatus').textContent === 'Complete');
        await select('runFloor', '1');
        await capture('function');
        await select('runScale', 'compressed');
        await click('runMirror');
        await change('runEnd', 50);
        await click('runPlay');
        await page.keyboard.press('Escape');
        assert.equal(await page.textContent('#runStatus'), 'Paused');
        await click('runRestart');
        await page.fill('#topFloor', '1');
        assert.equal(await page.textContent('#floorValue'), '1');
        await click('runClear');
        assert.equal(await page.inputValue('#topFloor'), '1');
        assert.equal(await page.textContent('#floorValue'), '1');
        assert.ok(await page.isHidden('#runInfo'));
        await change('formula', '(');
        await click('runPlay');
        assert.ok(await page.isVisible('#runError'));
        await click('runBack');
        stage = 'seabed';
        await page.evaluate(() => localStorage.setItem('zeta3d.seabed.grid',
            JSON.stringify({ reMin: -20, reMax: 20, imMin: -20, imMax: 20, step: 0.5 })));
        await click('seabedMode');
        await done();
        await capture('seabed');
        await select('view', 'top');
        await page.mouse.click(450, 409);
        await page.waitForSelector('#bedReading');
        assert.equal(await page.textContent('#bedMagnitude'), '0.5');
        assert.equal(await page.inputValue('#bedPalette'), 'depth');
        await select('bedPalette', 'absolute');
        assert.equal(await page.textContent('#bedRelation'), '|Re| > |Im|');
        await select('bedPalette', 'signed');
        assert.equal(await page.textContent('#bedRelation'), 'Re < Im');
        await change('bedFactor', 30);
        assert.ok(await page.isVisible('#bedClipped'));
        await change('bedLimit', 50);
        assert.equal(await page.textContent('#bedVisible'), '15 m');
        assert.equal(await page.textContent('#bedMid'), 'Equal');
        await select('bedPalette', 'depth');
        assert.equal(await page.textContent('#bedHigh'), '50+');
        assert.ok(await page.isHidden('#bedComparison'));
        await click('bedClear');
        await click('bedDrape');
        await click('bedRelief');
        await click('bedBuoys');
        await click('bedCritical');
        await change('bedStep', 0);
        assert.ok(await page.isVisible('#bedError'));
        await change('bedStep', 1);
        await done();
        await click('floorsMode');
        await click('reset');
        await enabled();
        stage = 'mobile';
        await page.setViewportSize({ width: 390, height: 844 });
        await click('showPanel');
        await click('hidePanel');
        await page.keyboard.press('q');
        await page.keyboard.press('e');
        await page.keyboard.press('r');
        await capture('mobile');
        assert.equal(errors, 0);
        console.log('Browser checks passed');
        return await page.evaluate(() => globalThis.__coverage__);
    } catch (error) {
        error.stage = stage;
        throw error;
    } finally {
        await browser.close();
        server.close();
    }
};
