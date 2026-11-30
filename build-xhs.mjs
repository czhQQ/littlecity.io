import { parse } from 'acorn';
import { unzipSync, zipSync } from 'fflate';
import { build } from 'vite';
import { Buffer } from 'node:buffer';
import { mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const fromRoot = (name) => resolve(root, name);
const output = fromRoot(process.env.XHS_OUTPUT_DIR ?? '../交付/小工具预览');
const archive = fromRoot(process.env.XHS_ARCHIVE_PATH ?? '../交付/港口小镇.zip');
const result = await build({
  configFile: false,
  root,
  base: './',
  publicDir: false,
  experimental: {
    renderBuiltUrl(filename, context) {
      if (context.hostType === 'js') return { runtime: JSON.stringify('./' + filename) };
      return { relative: true };
    },
  },
  resolve: { alias: { '@': fromRoot('src') } },
  define: { 'import.meta.env.VITE_XHS': JSON.stringify('1') },
  build: {
    write: false,
    target: ['es2017', 'chrome61'],
    cssTarget: 'chrome61',
    cssCodeSplit: false,
    modulePreload: false,
    assetsInlineLimit: 0,
    license: false,
    rolldownOptions: { output: {
      format: 'iife',
      name: 'HarborTown',
      codeSplitting: false,
      entryFileNames: 'app.js',
      assetFileNames: (asset) => {
        if (asset.names.some(name => name.endsWith('.css'))) return 'style.css';
        // These four pieces make up the playable island, including its first screen.
        if (asset.names.some(name => /(?:^|\/)(town\.webp|boat\.png|bridge\.png|stall\.png)$/.test(name))) {
          return 'critical/[name]-[hash][extname]';
        }
        return 'assets/[name]-[hash][extname]';
      },
    } },
  },
});

const files = {};
for (const item of (Array.isArray(result) ? result[0] : result).output) {
  const source = item.type === 'chunk' ? item.code : item.source;
  files[item.fileName] = Buffer.from(source);
}
const html = files['index.html'].toString('utf8').replace(
  /<script\b[^>]*\btype="module"[^>]*\bsrc="\.\/app\.js"[^>]*><\/script>/,
  '<script defer src="./app.js"></script>',
);
if (!html.includes('defer src="./app.js"') || !html.includes('href="./style.css"')) {
  throw new Error('Missing Harbor Town entry resources: ' + Object.keys(files).join(', ') + ' / ' + (html.match(/<(?:script|link)\b[^>]+>/g) ?? []).join(' '));
}
if (/<script\b(?![^>]*\bsrc=)|\son\w+\s*=|\btype="module"/i.test(html)) {
  throw new Error('Embedded scripts, event attributes and module entries are not supported');
}
for (const [, url] of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
  if (!url.startsWith('./') || url.split('/').includes('..') || !files[url.slice(2)]) {
    throw new Error('Entry references a missing package resource: ' + url);
  }
}
files['index.html'] = Buffer.from(html);
const notices = { 'Little City': await readFile(fromRoot('LICENSE'), 'utf8') };
notices['Three.js'] = await readFile(fromRoot('node_modules/three/LICENSE'), 'utf8');
files['licenses.json'] = Buffer.from(JSON.stringify(notices, null, 2) + '\n');
for (const [name, data] of Object.entries(files)) {
  if (!/^[^\\:]+[.](js|css|html|png|jpg|jpeg|gif|svg|webp|woff|woff2|json)$/i.test(name)
      || name.startsWith('/') || name.split('/').includes('..') || (name.endsWith('.html') && name !== 'index.html')) {
    throw new Error('Unsupported package member: ' + name);
  }
  if (name.endsWith('.js')) {
    const source = data.toString('utf8');
    parse(source, { ecmaVersion: 2017, sourceType: 'script' });
    if (source.includes('modulepreload')) throw new Error('Unexpected module preload runtime in ' + name);
  }
}
const zip = zipSync(files, { level: 6 });
if (zip.byteLength > 10 * 1024 * 1024) throw new Error('ZIP exceeds 10 MiB');
const checked = unzipSync(zip);
for (const [name, data] of Object.entries(files)) {
  if (!checked[name] || !data.equals(checked[name])) throw new Error('ZIP roundtrip failed: ' + name);
}
// The last ZIP is the ownership record for the matching preview. Only retire
// generated files whose contents still exactly match that archive.
let previous;
try {
  previous = unzipSync(await readFile(archive));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
await mkdir(output, { recursive: true });
async function retireChangedAssets(subdir = '') {
  const entries = await readdir(resolve(output, subdir), { withFileTypes: true });
  for (const entry of entries) {
    const name = subdir ? subdir + '/' + entry.name : entry.name;
    if (entry.isSymbolicLink()) throw new Error('Unexpected symlink in the preview: ' + name);
    if (entry.isDirectory()) {
      await retireChangedAssets(name);
    } else if (!Object.hasOwn(files, name)) {
      const absolute = resolve(output, name);
      if (!entry.isFile() || !previous?.[name] || !(await readFile(absolute)).equals(previous[name])) {
        throw new Error('Preview contains a file outside the last build: ' + name);
      }
      await unlink(absolute);
    }
  }
}
await retireChangedAssets();
for (const [name, data] of Object.entries(files)) {
  const destination = resolve(output, name);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, data);
}
await mkdir(dirname(archive), { recursive: true });
await writeFile(archive, zip);
console.log(archive + ' · ' + Object.keys(files).length + ' files · ' + zip.byteLength + ' bytes');
