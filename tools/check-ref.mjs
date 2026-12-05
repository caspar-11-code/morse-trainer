import fs from 'fs';
import { MorseAlphabet } from '../js/core.js';
const html = fs.readFileSync('index.html','utf8');
const re = /data-sym="([^"]+)"><b>[^<]*<\/b><span>([^<]+)<\/span>/g;
let m, n=0, bad=0;
const dec = s => s.replace(/&quot;/g,'"').replace(/&amp;/g,'&');
while ((m = re.exec(html))) { n++; const sym=dec(m[1]); const want = MorseAlphabet.pretty(MorseAlphabet.codeOfAny(sym)); if (want!==m[2]) { bad++; console.log('BAD', sym, m[2], 'should', want); } }
console.log(n, 'entries,', bad, 'bad; total in alphabet', MorseAlphabet.all().length);
