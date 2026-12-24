// Optional single-file build. The static site needs no build step.
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require(require.resolve('esbuild', { paths: [process.cwd()] }));
const root = path.resolve(__dirname, '..');
// Resolve source files from the project root even when the output directory is elsewhere.
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const dataUrl = (name, mime) => 'data:' + mime + ';base64,' + fs.readFileSync(path.join(root, name)).toString('base64');

function bundle(source) {
    return esbuild.buildSync({
        stdin: { contents: source, resolveDir: path.join(root, 'js') },
        alias: { three: path.join(root, 'vendor/three/three.module.min.js') },
        platform: 'browser', format: 'iife', target: 'es2022',
        bundle: true, write: false, minify: true
    }).outputFiles[0].text;
}

const worker = bundle(read('js/calculation-worker.js'));
// Use a self-contained classic worker, since the opaque file://
// origin can prevent module workers from loading.
const workerURL = "new URL('./calculation-worker.js', import.meta.url), { type: 'module' }";
const main = read('js/main.js');
if (!main.includes(workerURL)) throw new Error('Check the worker path.');
const script = bundle('const calculationURL = URL.createObjectURL(new Blob([' + JSON.stringify(worker) +
    '], {type:"text/javascript"}));\n' + main.replace(workerURL, 'calculationURL'));
const style = read('css/styles.css').replace(/url\('\.\.\/(vendor\/[^']+\.woff2)'\)/g,
    (_, file) => 'url("' + dataUrl(file, 'font/woff2') + '")');
const licenses = ['LICENSE', 'vendor/three/LICENSE', 'vendor/inter/LICENSE', 'vendor/plex/LICENSE']
    .map(read).join('\n\n');
const html = read('index.html')
    .replaceAll('./logo.svg', dataUrl('logo.svg', 'image/svg+xml'))
    .replace(/<link rel="stylesheet"[^>]+>/, () => '<style>\n' + style + '\n</style>')
    .replace(/<script type="importmap">[\s\S]*?<\/script>/, '')
    .replace(/<script type="module"[^>]*><\/script>/, '')
    .replace(/<script>[\s\S]*?<\/script>/, () => '<script type="text/plain" id="licenses">\n' + licenses +
        '\n</script>\n<script>' + script.replace(/<\/script/gi, String.raw`<\/script`) + '</script>');
fs.writeFileSync('Zeta-3D.html', html);
console.log('Zeta-3D.html', Buffer.byteLength(html), 'bytes');
