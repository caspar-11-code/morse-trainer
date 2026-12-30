// Every script and style must carry the same ?v= number: browsers cache them for hours, so a release that raises only
// some of the numbers could run new code with old modules. The copy for use without the internet (sw.js) must have the same
// number, list every file the page needs and know the checksums of the code, otherwise there is no copy or it is half empty.
//   node tools/check-versions.mjs            only checks
//   node tools/check-versions.mjs --write    first writes the current version and checksums into sw.js
import fs from 'fs';
import { createHash } from 'crypto';
const read = (f) => fs.readFileSync(f, 'utf8');
const checksum = (f) => createHash('sha256').update(read(f).replace(/\r\n/g, '\n')).digest('hex').slice(0, 16);
const files = ['index.html', '404.html', ...fs.readdirSync('js').filter((f) => f.endsWith('.js')).map((f) => 'js/' + f)];
const found = [], missing = [];
for (const f of files) {
  for (const m of read(f).matchAll(/(?:from\s+'|(?:src|href)=")((?:\.\/|\/?js\/|\/)?[\w-]+\.(?:js|css))(?:\?v=(\d+))?['"]/g)) if (!/404\.(js|css)$/.test(m[1])) (m[2] ? found : missing).push({ f, file: m[1], v: m[2] });
}
const versions = [...new Set(found.map((x) => x.v))];
const bad = missing.map((x) => `NO VERSION ${x.f} ${x.file}`);
if (versions.length !== 1) for (const x of found) bad.push(`v${x.v} ${x.f} ${x.file}`);

const code = ['styles.css', ...fs.readdirSync('js').filter((f) => f.endsWith('.js')).sort().map((f) => 'js/' + f)];
if (process.argv.includes('--write') && versions.length === 1) {
  const sums = code.map((f) => `  '${f}': '${checksum(f)}',\n`).join('');
  fs.writeFileSync('sw.js', read('sw.js').replace(/const VERSION = '\d+'/, `const VERSION = '${versions[0]}'`).replace(/(const CODE = \{\r?\n)[\s\S]*?(\};)/, (m, a, z) => a + sums + z));
}
const { VERSION: swVersion, CODE, FILES: saved } = new Function('self', read('sw.js') + '\nreturn { VERSION, CODE, FILES };')({ addEventListener() {} });
if (swVersion !== versions[0]) bad.push(`sw.js has version ${swVersion}, the page ${versions[0]}`);
for (const f of code) if (CODE[f] !== checksum(f)) bad.push(`sw.js has an old checksum of ${f}: run with --write`);
const needed = ['/', '/manifest.webmanifest', ...code.map((f) => `/${f}?v=${versions[0]}`),
  ...[...read('styles.css').matchAll(/url\('([^']+)'\)/g)].map((m) => '/' + m[1]),
  ...JSON.parse(read('manifest.webmanifest')).icons.map((i) => '/' + i.src),
  ...[...read('index.html').matchAll(/<link rel="(?:icon|apple-touch-icon|preload)" href="([^"]+)"/g)].map((m) => '/' + m[1])];
for (const f of new Set(needed)) if (!saved.includes(f)) bad.push(`sw.js does not save ${f}`);
for (const f of saved) if (f !== '/' && !fs.existsSync('.' + f.split('?')[0])) bad.push(`sw.js lists a file that does not exist: ${f}`);

for (const x of bad) console.log(x);
console.log(bad.length ? 'BAD' : `OK: ${found.length} links, all v${versions[0]}; ${saved.length} files saved for use without the internet`);
process.exit(bad.length ? 1 : 0);
