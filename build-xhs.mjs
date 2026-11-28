import { build } from 'vite';
import { parse } from 'acorn';
import postcss from 'postcss';
import { access, cp, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const relative = (name) => resolve(root, name);
const output = relative(process.env.XHS_OUTPUT_DIR ?? 'xhs-dist');
const archive = relative(process.env.XHS_ARCHIVE_PATH ?? 'Little-City-XHS-local.zip');
const tracks = ['little-city-piano', 'little-city-piano-2', 'little-city-piano-3'];
const publicFiles = (await readdir(relative('public'))).filter((name) => /\.(png|svg)$/.test(name));

const result = await build({
  configFile: false,
  root,
  base: './',
  publicDir: false,
  resolve: {
    alias: [
      { find: /^@\/app\/analytics$/, replacement: relative('src/app/analytics-xhs.ts') },
      { find: '@', replacement: relative('src') },
    ],
  },
  define: { 'import.meta.env.VITE_XHS': JSON.stringify('1') },
  build: {
    outDir: output,
    target: ['es2017', 'chrome61'],
    cssTarget: 'chrome61',
    sourcemap: false,
    modulePreload: false,
    license: false,
    lib: { entry: relative('src/app/main.ts'), formats: ['iife'], name: 'LittleCity', fileName: () => 'app.js' },
    rolldownOptions: { output: { codeSplitting: false } },
  },
});
if (!Array.isArray(result) || result.length !== 1) throw new Error('Expected one classic script bundle');

function fallbackCss(source) {
  const css = postcss.parse(source);
  css.walkDecls((declaration) => {
    if (declaration.prop === 'inset') {
      const values = declaration.value.split(/\s+/);
      const [top, right = top, bottom = top, left = right] = values;
      for (const [prop, value] of Object.entries({ top, right, bottom, left })) {
        declaration.cloneBefore({ prop, value });
      }
    }
    let value = declaration.value
      .replace(/env\(safe-area-inset-\w+\)/g, '0px')
      .replace(/([\d.]+)dvh\b/g, '$1vh');
    // The legacy WebView ignores min()/max(). Retain a conservative size when their
    // first alternative uses the viewport and put hard limits on known panels below.
    if (/^min\(.*\)$/.test(value)) {
      value = value.slice(4, -1).split(/,\s*/)[0];
    }
    value = value.replace(/color-mix\(in srgb, (var\(--lc-ink\)) (\d+)%, transparent\)/g,
      (_, color, opacity) => 'rgba(58, 47, 42, ' + (Number(opacity) / 100) + ')');
    value = value.replace(/color-mix\(in srgb, (var\([\w-]+\)) \d+%, (?:var\([\w-]+\)|[\w#]+)\)/g, '$1');
    if (declaration.value !== value) declaration.cloneBefore({ value });
    if (declaration.prop === 'gap') declaration.cloneBefore({ prop: 'grid-gap' });
    if (declaration.prop === 'column-gap') declaration.cloneBefore({ prop: 'grid-column-gap' });
  });
  return css.toString();
}

await mkdir(output, { recursive: true });
for (const name of publicFiles) await cp(relative('public/' + name), resolve(output, name));
await cp(relative('public/guide'), resolve(output, 'guide'), { recursive: true });

const styles = [await readFile(relative('src/ui/ui.css'), 'utf8')];
for (const item of result[0].output) {
  if (item.type === 'asset' && item.fileName.endsWith('.css')) {
    const path = resolve(output, item.fileName);
    styles.push(await readFile(path, 'utf8'));
    await unlink(path);
  }
}
await writeFile(resolve(output, 'style.css'), fallbackCss(styles.join('\n')) + `
@supports not (width: min(100%, 820px)) {
  .lc-loading svg { max-width: 60vw; }
  .lc-towns { max-width: 100%; }
  .lc-sound-pop { max-width: calc(100vw - 20px); }
  .lc-link-box input { max-width: 340px; }
}
`);

const musicDirectory = resolve(output, 'music');
await mkdir(musicDirectory, { recursive: true });
for (const name of tracks) {
  const content = await readFile(relative('public/music/' + name + '.mp3'));
  const chunks = [];
  const chunkBytes = 96 * 1024;
  for (let offset = 0; offset < content.length; offset += chunkBytes) {
    chunks.push(content.subarray(offset, offset + chunkBytes).toString('base64'));
  }
  // The container allows package-local classic scripts, while MP3 files are outside its ZIP whitelist.
  const source = 'document.currentScript.littleCityTrack = ' + JSON.stringify([content.length, chunks]) + ';\n';
  parse(source, { ecmaVersion: 2017, sourceType: 'script' });
  await writeFile(resolve(musicDirectory, name + '.js'), source);
}
await cp(relative('compat-xhs.js'), resolve(output, 'compat.js'));

const projectLicense = await readFile(relative('LICENSE'), 'utf8');
const threeLicense = await readFile(relative('node_modules/three/LICENSE'), 'utf8');
const html = (await readFile(relative('index.html'), 'utf8'))
  .replace('<html lang="en">', '<html lang="zh-Hans">')
  .replace(/<title>[^<]*<\/title>/, '<title>Little City · 手绘小镇</title>')
  .replace(/<meta name="description" content="[^"]*"\s*\/>/, '<meta name="description" content="手绘风格的城市建造游戏。放下几块积木，看小镇慢慢长大。" />')
  .replace(/<meta\b[^>]*\bname="author"[^>]*>\s*/g, '')
  .replace(/<link\b[^>]*\brel="(?:canonical|shortcut icon|manifest)"[^>]*>\s*/g, '')
  .replace(/<meta\b[^>]*\b(?:property="og:[^"]*"|name="twitter:[^"]*")[^>]*>\s*/g, '')
  .replace('href="/src/ui/ui.css"', 'href="./style.css"')
  .replaceAll('href="/', 'href="./')
  .replace(/<main class="lc-about">[\s\S]*?<\/main>/, '<main class="lc-about"><h1>Little City · 手绘小镇</h1><p>选择建筑，再点岛上的空地放置。</p></main>')
  .replace(/<style>([\s\S]*?)<\/style>/, (_, css) => '<style>' + fallbackCss(css) + '</style>')
  .replace('Drawing your town…', '正在画你的小镇…')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>\s*/g, '')
  .replace('</body>', [
    '  <script src="./compat.js" defer></script>',
    '  <script src="./app.js" defer></script>',
    '</body>',
  ].join('\n'));
if (!html.includes('href="./style.css"')) throw new Error('Missing Little City stylesheet in the XHS entry');
for (const [, resource] of html.matchAll(/\b(?:src|href)="([^"]+)"/g)) {
  if (!resource.startsWith('./') || resource.split('/').includes('..')) {
    throw new Error(`XHS entry requires a package-relative resource: ${resource}`);
  }
  await access(resolve(output, resource));
}
await writeFile(resolve(output, 'index.html'), html);
await writeFile(resolve(output, 'licenses.json'), JSON.stringify({
  'Little City': projectLicense,
  'Three.js': threeLicense,
}, null, 2) + '\n');

for (const name of ['app.js', 'compat.js']) {
  parse(await readFile(resolve(output, name), 'utf8'), { ecmaVersion: 2017, sourceType: 'script' });
}

const python = process.env.XHS_PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
await mkdir(dirname(archive), { recursive: true });
const zip = spawnSync(python, ['-c', `
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile
import sys

root, archive = map(Path, sys.argv[1:])
allowed = {'.html', '.js', '.css', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.woff', '.woff2', '.json'}
files = sorted(path for path in root.rglob('*') if path.is_file())
assert all(path.suffix in allowed for path in files)
assert [path.relative_to(root).as_posix() for path in files if path.suffix == '.html'] == ['index.html']
with ZipFile(archive, 'w', compression=ZIP_DEFLATED) as output:
    for path in files:
        output.write(path, path.relative_to(root))
with ZipFile(archive) as output:
    assert output.testzip() is None
assert archive.stat().st_size <= 10 * 1024 * 1024, 'XHS ZIP exceeds 10 MiB'
print(f'{archive.name}: {len(files)} files, {archive.stat().st_size:,} bytes')
`, output, archive], { stdio: 'inherit' });
if (zip.error) throw zip.error;
if (zip.status !== 0) process.exitCode = zip.status ?? 1;
