// Run: node test/core.test.mjs
import { MorseAlphabet, MorseTree, KeyerDecoder, Trainer, Timing, Kind, makeRng, sends } from '../js/core.js';

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('FAIL', msg); } };

// --- alphabet
const a = new MorseAlphabet(true, true);
ok(a.decode('.-').symbol === 'A', 'decode A');
ok(a.codeOf('Ż') === '--..-', 'Ż code');
ok(MorseAlphabet.pretty('.-') === '· −', 'pretty');
ok(MorseAlphabet.normalize('żółw', false) === 'ZOLW', 'normalize');
ok(Timing.textUnits(a, 'PARIS') === 43, 'PARIS units = 43 (+7 word gap = 50)');

// --- tree
const tree = MorseTree.build(a.treeEntries(), 1.0);
ok(tree.find('.').label === 'E' && tree.find('-').label === 'T', 'tree roots');
ok(tree.deepest('.-.-.-.-').code.length <= 8, 'deepest');
const cells = new Set(tree.nodes.map((n) => n.x + ',' + n.y));
ok(cells.size === tree.nodes.length, 'no overlapping tree cells');

// --- decoder: simulated sender with jitter
function send(text, wpm, jitter, seed, gapScale = 1) {
  const rng = makeRng(seed);
  let out = '';
  const dec = new KeyerDecoder(a, {
    onCodeChanged() {},
    onCharacter(code, e) { out += e ? e.symbol : '#'; },
    onWordBreak() { out += ' '; },
    onErrorSign() { out += '!'; },
  });
  dec.setSpeedWpm(12);
  const u = 1200 / wpm;
  let t = 1000;
  const j = (x) => x * (1 + (rng.nextDouble() * 2 - 1) * jitter);
  const words = text.split(' ');
  for (let wi = 0; wi < words.length; wi++) {
    const w = words[wi];
    for (let ci = 0; ci < w.length; ci++) {
      const code = a.codeOf(w[ci]);
      for (let k = 0; k < code.length; k++) {
        dec.keyDown(t);
        t += j(code[k] === '.' ? u : 3 * u);
        dec.keyUp(t);
        for (let s = 0; s < 4; s++) dec.tick(t + s);
        const gap = k < code.length - 1 ? u * gapScale : ci < w.length - 1 ? 3 * u * gapScale : 7 * u * gapScale;
        const end = t + j(gap);
        while (t < end) { t += 5; dec.tick(t); }
      }
    }
  }
  for (let s = 0; s < 2000; s++) { t += 10; dec.tick(t); }
  return { out: out.trim(), dec };
}
const msg = 'CQ CQ DE SP5ABC TEST MORSE TRAINER PARIS PARIS';
for (const [wpm, jit, label] of [[12, 0.1, '12wpm'], [20, 0.15, '20wpm'], [30, 0.1, '30wpm'], [8, 0.2, '8wpm']]) {
  const { out, dec } = send(msg, wpm, jit, 7);
  // allow warm-up errors in the first two words while the decoder learns
  const tail = out.split(' ').slice(2).join(' ');
  ok(tail === msg.split(' ').slice(2).join(' '), `${label}: decoded "${out}"`);
  ok(Math.abs(dec.wpm() - wpm) / wpm < 0.35, `${label}: learned wpm ${dec.wpm().toFixed(1)}`);
}

// --- trainer
const tr = new Trainer(true, false, 'POLISH', 42);
const lesson = tr.buildLesson();
ok(lesson.tasks.length === 10, 'lesson has 10 tasks');
ok(lesson.tasks[0].kind === Kind.INTRO && lesson.tasks[0].text === 'E', 'first task introduces E');
ok(lesson.newChars.join('') === 'ET', 'new chars E, T');
for (const t of lesson.tasks) {
  if (t.kind === Kind.LISTEN_CHOOSE) ok(t.options.includes(t.text), 'choose options include answer');
  if (sends(t)) {
    for (const ch of t.text) ok(ch === 'E' || ch === 'T', 'only unlocked chars: ' + t.text);
    if (t.kind === Kind.SEND_CHAR || t.kind === Kind.SEND_WORD) {
      for (const ch of t.text) tr.recordChar(ch, true, 100);
    }
  }
  tr.finishTask(t, { correct: true, timedOut: false, timeRatio: -1, ms: 2000 });
}
const res = tr.finishLesson(20000);
ok(res.stars === 3 && res.accuracy === 100, 'perfect lesson = 3 stars');
ok(res.unlocked === 'A', 'unlocks A after good lesson, got ' + res.unlocked);
const saved = JSON.parse(JSON.stringify(tr.toJSON()));
const tr2 = new Trainer(true, false, 'POLISH', 1);
tr2.load(saved);
ok(tr2.unlocked === 3 && tr2.lessonsDone === 1 && tr2.charAccuracy('E') === 1, 'save/load roundtrip');
ok(tr2.history.length === 1 && tr2.history[0].stars === 3, 'history restored');
// many lessons: words appear once enough letters unlocked
const tr3 = new Trainer(false, false, 'ENGLISH', 3);
tr3.setUnlocked(12);
const l3 = tr3.buildLesson();
ok(l3.tasks.some((t) => t.kind === Kind.SEND_WORD && t.text.length >= 2), 'word tasks at level 12');
ok(tr3.sprintTask().text.length >= 1, 'sprint task');

console.log(`${checks - fails}/${checks} OK`);
process.exit(fails ? 1 : 0);
