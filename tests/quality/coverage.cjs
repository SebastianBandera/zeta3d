// Run in the disposable Playwright container described in REFACTORIZACION-SONARQUBE.md.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createInstrumenter } = require('istanbul-lib-instrument');
const { createCoverageMap } = require('istanbul-lib-coverage');
const { createContext } = require('istanbul-lib-report');
const reports = require('istanbul-reports');
const { exercise } = require('./browser.cjs');

const root = '/app';
const output = '/reports';
const map = createCoverageMap({});
const project = fs.mkdtempSync('/tmp/zeta-');
const assets = ['index.html', 'css', 'vendor', 'logo.svg', 'LICENSE'];
for (const name of assets) fs.symlinkSync(path.join(root, name), path.join(project, name));
fs.cpSync(root + '/tests', project + '/tests', { recursive: true });
fs.mkdirSync(project + '/js');
fs.mkdirSync(project + '/results');
const preload = project + '/save.cjs';
fs.writeFileSync(preload, `
    process.on('exit', () => {
        if (globalThis.__coverage__) require('node:fs').writeFileSync(
            __dirname + '/results/' + process.pid + '.json', JSON.stringify(globalThis.__coverage__));
    });
`);

function instrument(name) {
    const tool = createInstrumenter({ esModules: name.endsWith('.js'), compact: false });
    const file = path.join(root, name);
    const code = tool.instrumentSync(fs.readFileSync(file, 'utf8'), file);
    map.addFileCoverage(tool.lastFileCoverage());
    return code;
}

async function run() {
    for (const file of fs.readdirSync(root + '/js').filter(f => f.endsWith('.js')))
        fs.writeFileSync(project + '/js/' + file, instrument('js/' + file));
    execFileSync(process.execPath, ['--require', preload, '--test', '--test-reporter=dot', 'tests/*.test.mjs'],
        { cwd: project, stdio: 'inherit' });

    // Exercise the build itself against the original sources, never the instrumented browser bundle.
    const build = project + '/build';
    fs.mkdirSync(build + '/tools', { recursive: true });
    for (const name of [...assets, 'js']) fs.symlinkSync(path.join(root, name), path.join(build, name));
    fs.writeFileSync(build + '/tools/portable.cjs', instrument('tools/portable.cjs'));
    execFileSync(process.execPath, ['--require', preload, build + '/tools/portable.cjs'], { stdio: 'inherit' });
    for (const file of fs.readdirSync(project + '/results'))
        map.merge(JSON.parse(fs.readFileSync(project + '/results/' + file)));

    map.merge(await exercise(project, output));
    const context = createContext({ dir: output, coverageMap: map });
    reports.create('lcovonly', { projectRoot: root }).execute(context);
    reports.create('text-summary').execute(context);
}

run().catch(error => {
    console.error('Verification failed:', error.name, error.stage || 'instrumentation or tests');
    process.exitCode = 1;
});
