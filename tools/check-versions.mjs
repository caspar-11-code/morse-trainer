// Every script and style must carry the same ?v= number: browsers cache them for hours, so a release that raises only
// some of the numbers could run new code with old modules.
import fs from 'fs';
const files = ['index.html', ...fs.readdirSync('js').filter((f) => f.endsWith('.js')).map((f) => 'js/' + f)];
const found = [], missing = [];
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/(?:from\s+'|(?:src|href)=")((?:\.\/|js\/)?[\w-]+\.(?:js|css))(?:\?v=(\d+))?['"]/g)) (m[2] ? found : missing).push({ f, file: m[1], v: m[2] });
}
const versions = [...new Set(found.map((x) => x.v))];
for (const x of missing) console.log('NO VERSION', x.f, x.file);
if (versions.length !== 1) for (const x of found) console.log('v' + x.v, x.f, x.file);
const ok = !missing.length && versions.length === 1;
console.log(ok ? `OK: ${found.length} links, all v${versions[0]}` : 'BAD');
process.exit(ok ? 0 : 1);
