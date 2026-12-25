/*!
Required Notice: Copyright 2026 Kacper (KWH), https://morse.gamestheory.org/
License: PolyForm Noncommercial 1.0.0, https://github.com/caspar-11-code/morse-trainer/blob/main/LICENSE
*/
// Morse Trainer — core logic (ported 1:1 from the Android app's Java sources: MorseAlphabet, Timing,
// MorseTree, KeyerDecoder, WordLists, Trainer). Pure JS, no DOM — tested in Node (test/core.test.mjs).

// ------------------------------------------------------------------ alphabet

export const Category = { LETTER: 'LETTER', DIGIT: 'DIGIT', POLISH: 'POLISH', PUNCTUATION: 'PUNCTUATION' };

const ALL = [];
function addAll(cat, pairs) {
  for (let i = 0; i < pairs.length; i += 2) ALL.push(Object.freeze({ symbol: pairs[i], code: pairs[i + 1], category: cat }));
}
addAll(Category.LETTER, [
  'A', '.-', 'B', '-...', 'C', '-.-.', 'D', '-..', 'E', '.', 'F', '..-.', 'G', '--.',
  'H', '....', 'I', '..', 'J', '.---', 'K', '-.-', 'L', '.-..', 'M', '--', 'N', '-.',
  'O', '---', 'P', '.--.', 'Q', '--.-', 'R', '.-.', 'S', '...', 'T', '-', 'U', '..-',
  'V', '...-', 'W', '.--', 'X', '-..-', 'Y', '-.--', 'Z', '--..']);
addAll(Category.DIGIT, [
  '1', '.----', '2', '..---', '3', '...--', '4', '....-', '5', '.....',
  '6', '-....', '7', '--...', '8', '---..', '9', '----.', '0', '-----']);
addAll(Category.POLISH, [
  'Ą', '.-.-', 'Ć', '-.-..', 'Ę', '..-..', 'Ł', '.-..-', 'Ń', '--.--',
  'Ó', '---.', 'Ś', '...-...', 'Ź', '--..-.', 'Ż', '--..-', 'CH', '----']);
addAll(Category.PUNCTUATION, [
  '.', '.-.-.-', ',', '--..--', '?', '..--..', '/', '-..-.', '=', '-...-',
  '!', '-.-.--', "'", '.----.', '"', '.-..-.', '(', '-.--.', ')', '-.--.-',
  ':', '---...', ';', '-.-.-.', '+', '.-.-.', '-', '-....-', '@', '.--.-.',
  '&', '.-...', '_', '..--.-']);

export class MorseAlphabet {
  static ERROR_DOTS = 8;

  constructor(polish, punctuation) {
    this.polish = !!polish;
    this.punctuation = !!punctuation;
    this.byCode = new Map();
    this.bySymbol = new Map();
    for (const e of ALL) {
      if (e.category === Category.POLISH && !this.polish) continue;
      if (e.category === Category.PUNCTUATION && !this.punctuation) continue;
      this.byCode.set(e.code, e);
      this.bySymbol.set(e.symbol, e);
    }
  }

  decode(code) { return this.byCode.get(code) || null; }
  entry(symbol) { return this.bySymbol.get(symbol) || null; }
  codeOf(symbol) { const e = this.bySymbol.get(symbol); return e ? e.code : null; }
  entries() { return [...this.bySymbol.values()]; }
  treeEntries() { return this.entries().filter((e) => e.category !== Category.PUNCTUATION); }

  static codeOfAny(symbol) { const e = ALL.find((x) => x.symbol === symbol); return e ? e.code : null; }
  static all() { return ALL; }

  static normalize(text, keepPolish) {
    const up = text.toUpperCase();
    if (keepPolish) return up;
    let out = '';
    for (const ch of up) out += MorseAlphabet.stripPolish(ch);
    return out;
  }

  static isPolishLetter(c) { return 'ĄĆĘŁŃÓŚŹŻ'.includes(c); }

  static stripPolish(c) {
    switch (c) {
      case 'Ą': return 'A';
      case 'Ć': return 'C';
      case 'Ę': return 'E';
      case 'Ł': return 'L';
      case 'Ń': return 'N';
      case 'Ó': return 'O';
      case 'Ś': return 'S';
      case 'Ź':
      case 'Ż': return 'Z';
      default: return c;
    }
  }

  /** ".-" → "· −" */
  static pretty(code) { return [...code].map((c) => (c === '.' ? '·' : '−')).join(' '); }
}

// ------------------------------------------------------------------ timing (PARIS, Farnsworth)

export const Timing = {
  unitMs(wpm) { return 1200 / wpm; },

  codeUnits(code) {
    if (!code) return 0;
    let u = 0;
    for (const c of code) u += c === '.' ? 1 : 3;
    return u + code.length - 1;
  },

  textUnits(a, text) {
    let units = 0, prevChar = false, pendingSpace = false;
    for (const ch of text) {
      if (ch === ' ') { pendingSpace = prevChar; continue; }
      const code = a.codeOf(ch);
      if (code == null) continue;
      if (prevChar) units += pendingSpace ? 7 : 3;
      units += Timing.codeUnits(code);
      prevChar = true;
      pendingSpace = false;
    }
    return units;
  },

  /** [tone, silence, tone, …] in ms, starting with a tone. */
  sequence(a, text, charWpm, effWpm) {
    const c = Math.max(3, charWpm);
    const s = Math.max(3, Math.min(effWpm, c));
    const u = 1200 / c;
    let charGap = 3 * u, wordGap = 7 * u;
    if (s < c) {
      const ta = ((60 * c - 37.2 * s) / (s * c)) * 1000;
      charGap = (3 * ta) / 19;
      wordGap = (7 * ta) / 19;
    }
    const out = [];
    let prevChar = false, pendingSpace = false;
    for (const ch of text) {
      if (ch === ' ') { pendingSpace = prevChar; continue; }
      const code = a.codeOf(ch);
      if (code == null) continue;
      if (prevChar) out.push(Math.round(pendingSpace ? wordGap : charGap));
      for (let k = 0; k < code.length; k++) {
        if (k > 0) out.push(Math.round(u));
        out.push(Math.round(code[k] === '.' ? u : 3 * u));
      }
      prevChar = true;
      pendingSpace = false;
    }
    return out;
  },

  codeSequence(code, wpm) {
    const u = 1200 / Math.max(3, wpm);
    const r = [];
    for (let k = 0; k < code.length; k++) {
      if (k > 0) r.push(Math.round(u));
      r.push(Math.round(code[k] === '.' ? u : 3 * u));
    }
    return r;
  },

  totalMs(seq) { return seq.reduce((t, v) => t + v, 0); },
};

// ------------------------------------------------------------------ tree layout ("HV" drawing, Pareto options)

const EMPTY_OPT = { w: 0, h: 0, mode: 0, hOpt: null, vOpt: null };

export class MorseTree {
  constructor() {
    this.root = { code: '', label: null, category: null, parent: null, dot: null, dash: null, horizontal: true, x: 0, y: 0, lx: 0, ly: 0 };
    this.nodes = [];
    this.byCode = new Map([['', this.root]]);
    this.minX = 0; this.maxX = 0; this.maxY = 0;
  }

  /** @param aspect width / height of the available area */
  static build(entries, aspect) {
    const t = new MorseTree();
    for (const e of entries) t.insert(e);
    t.layout(aspect);
    return t;
  }

  columns() { return this.maxX - this.minX + 1; }
  rows() { return this.maxY + 1; }
  find(code) { return this.byCode.get(code) || null; }

  deepest(code) {
    let n = this.root;
    for (const c of code) {
      const ch = c === '.' ? n.dot : n.dash;
      if (!ch) break;
      n = ch;
    }
    return n;
  }

  insert(e) {
    let n = this.root;
    for (let i = 0; i < e.code.length; i++) {
      const c = e.code[i];
      let child = c === '.' ? n.dot : n.dash;
      if (!child) {
        child = { code: e.code.slice(0, i + 1), label: null, category: null, parent: n, dot: null, dash: null, horizontal: true, x: 0, y: 0, lx: 0, ly: 0 };
        if (c === '.') n.dot = child; else n.dash = child;
        this.byCode.set(child.code, child);
        this.nodes.push(child);
      }
      n = child;
    }
    n.label = e.symbol;
    n.category = e.category;
  }

  layout(aspect) {
    assignDirections(this.root.dot, true);
    assignDirections(this.root.dash, true);
    const memo = new Map();
    const dotOpts = this.root.dot ? options(this.root.dot, memo) : [EMPTY_OPT];
    const dashOpts = this.root.dash ? options(this.root.dash, memo) : [EMPTY_OPT];
    let bestDot = null, bestDash = null, bestCell = -1, bestArea = Infinity, bestDiff = Infinity;
    for (const a of dotOpts) {
      for (const b of dashOpts) {
        const cols = 1 + a.w + b.w;
        const rows = Math.max(1, Math.max(a.h, b.h));
        const cell = Math.min(aspect / cols, 1 / rows);
        const area = cols * rows;
        const diff = Math.abs(a.h - b.h);
        let better;
        if (cell > bestCell + 1e-9) better = true;
        else if (cell < bestCell - 1e-9) better = false;
        else if (area !== bestArea) better = area < bestArea;
        else better = diff < bestDiff;
        if (better) { bestCell = cell; bestArea = area; bestDiff = diff; bestDot = a; bestDash = b; }
      }
    }
    if (this.root.dot) place(this.root.dot, bestDot, 0, 0);
    if (this.root.dash) place(this.root.dash, bestDash, 0, 0);
    this.minX = 0; this.maxX = 0; this.maxY = 0;
    for (const n of this.nodes) {
      const dotSide = n.code[0] === '.';
      n.x = dotSide ? 1 + n.lx : -(1 + n.lx);
      n.y = n.ly;
      this.minX = Math.min(this.minX, n.x);
      this.maxX = Math.max(this.maxX, n.x);
      this.maxY = Math.max(this.maxY, n.y);
    }
  }
}

function assignDirections(n, horizontal) {
  if (!n) return;
  n.horizontal = horizontal;
  const last = n.code[n.code.length - 1];
  assignDirections(n.dot, last === '.' ? horizontal : !horizontal);
  assignDirections(n.dash, last === '-' ? horizontal : !horizontal);
}
function hChild(n) {
  if (n.dot && n.dot.horizontal) return n.dot;
  if (n.dash && n.dash.horizontal) return n.dash;
  return null;
}
function vChild(n) {
  if (n.dot && !n.dot.horizontal) return n.dot;
  if (n.dash && !n.dash.horizontal) return n.dash;
  return null;
}
function options(n, memo) {
  const cached = memo.get(n);
  if (cached) return cached;
  const hc = hChild(n), vc = vChild(n);
  const out = [];
  if (!hc && !vc) out.push({ w: 1, h: 1, mode: 0, hOpt: null, vOpt: null });
  else if (!vc) for (const a of options(hc, memo)) out.push({ w: 1 + a.w, h: Math.max(1, a.h), mode: 0, hOpt: a, vOpt: null });
  else if (!hc) for (const b of options(vc, memo)) out.push({ w: Math.max(1, b.w), h: 1 + b.h, mode: 0, hOpt: null, vOpt: b });
  else {
    for (const a of options(hc, memo)) {
      for (const b of options(vc, memo)) {
        out.push({ w: b.w + a.w, h: Math.max(1 + b.h, a.h), mode: 1, hOpt: a, vOpt: b });
        out.push({ w: Math.max(1 + a.w, b.w), h: a.h + b.h, mode: 2, hOpt: a, vOpt: b });
      }
    }
  }
  const front = pareto(out);
  memo.set(n, front);
  return front;
}
function pareto(list) {
  list.sort((p, q) => (p.w !== q.w ? p.w - q.w : p.h - q.h));
  const out = [];
  let bestH = Infinity;
  for (const o of list) if (o.h < bestH) { out.push(o); bestH = o.h; }
  return out;
}
function place(n, o, x, y) {
  n.lx = x; n.ly = y;
  const hc = hChild(n), vc = vChild(n);
  if (o.mode === 0) {
    if (hc) place(hc, o.hOpt, x + 1, y);
    if (vc) place(vc, o.vOpt, x, y + 1);
  } else if (o.mode === 1) {
    place(vc, o.vOpt, x, y + 1);
    place(hc, o.hOpt, x + o.vOpt.w, y);
  } else {
    place(hc, o.hOpt, x + 1, y);
    place(vc, o.vOpt, x, y + o.hOpt.h);
  }
}

// ------------------------------------------------------------------ adaptive straight-key decoder

const MIN_WPM = 3, MAX_WPM = 50, HISTORY = 12, GAP_HISTORY = 40, GAP_MIN_SAMPLES = 6, DEBOUNCE_MS = 12;
const IDLE_MS = 15000, GAP_CAP_MS = 6000, WORD_FACTOR = 1.85;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clampWpm = (w) => clamp(w, MIN_WPM, MAX_WPM);

/**
 * listener: { onCodeChanged(code), onCharacter(code, entry|null), onWordBreak(), onErrorSign() }
 * Times are passed in from outside (ms) so the logic is testable.
 */
export class KeyerDecoder {
  static MIN_WPM = MIN_WPM;
  static MAX_WPM = MAX_WPM;

  constructor(alphabet, listener) {
    this.alphabet = alphabet;
    this.listener = listener;
    this.adaptive = true;
    this.fixedWpm = 12;
    this.tolerance = 1.0;
    this.history = new Array(HISTORY).fill(0);
    this.gaps = new Array(GAP_HISTORY).fill(0);
    this.elems = new Array(16).fill(0);
    this.expected = null;
    this.down = false; this.downAt = 0; this.upAt = 0; this.haveUp = false;
    this.code = '';
    this.charPending = false; this.wordPending = false;
    this.gapsLearned = false; this.intraU = 0; this.interU = 0; this.cutU = 0; this.letterEndU = -1;
    this.setSpeedWpm(12);
  }

  setAlphabet(a) { this.alphabet = a; }
  setAdaptive(on) { this.adaptive = !!on; }
  setFixedWpm(wpm) { this.fixedWpm = clampWpm(wpm); }
  setTolerance(t) { this.tolerance = clamp(t, 0.6, 3.0); }
  setExpected(next) { this.expected = next ? next : null; }

  setSpeedWpm(wpm) {
    this.dotMs = 1200 / clampWpm(wpm);
    this.dashMs = 3 * this.dotMs;
    this.historyCount = 0; this.historyPos = 0;
    this.forgetGaps();
  }

  restoreSpeed(dot, dash) {
    if (!(dot > 0) || !(dash > 0)) return;
    this.dotMs = clamp(dot, 1200 / MAX_WPM, 1200 / MIN_WPM);
    this.dashMs = clamp(dash, 1.6 * this.dotMs, 5.0 * this.dotMs);
    this.historyCount = 0; this.historyPos = 0;
  }

  restoreGaps(intraUnits, interUnits, cutUnits) {
    if (!(intraUnits > 0) || !(interUnits > intraUnits)) return;
    this.intraU = intraUnits;
    this.interU = interUnits;
    this.cutU = cutUnits > 0 ? cutUnits : Math.sqrt(intraUnits * interUnits);
    this.gapsLearned = true;
    this.clampGaps();
    this.letterEndU = -1;
  }

  forgetGaps() { this.gapCount = 0; this.gapPos = 0; this.gapsLearned = false; this.letterEndU = -1; }

  intraGapUnits() { return this.gapsLearned ? this.intraU : -1; }
  interGapUnits() { return this.gapsLearned ? this.interU : -1; }
  cutGapUnits() { return this.gapsLearned ? this.cutU : -1; }

  unitMs() { return this.adaptive ? (this.dotMs + this.dashMs / 3) / 2 : 1200 / this.fixedWpm; }
  wpm() { return 1200 / this.unitMs(); }

  effectiveWpm() {
    if (!this.adaptive) return this.fixedWpm;
    const u = this.unitMs();
    const intra = (this.gapsLearned ? this.intraU : 1.0) * u;
    const inter = (this.gapsLearned ? this.interU : 3.0) * u;
    const ms = 10 * this.dotMs + 4 * this.dashMs + 9 * intra + (4 + 7 / 3) * inter;
    return 60000 / ms;
  }

  dashThresholdMs() { return this.adaptive ? (this.dotMs + this.dashMs) / 2 : 2 * this.unitMs(); }

  baseCharGapMs() {
    const u = this.unitMs();
    let t = (this.adaptive && this.gapsLearned ? this.cutU : 2.0) * u;
    t = Math.max(t, 1.3 * u) * this.tolerance;
    return Math.min(t, Math.min(12 * u, 3000));
  }

  charGapMs() {
    let t = this.baseCharGapMs();
    const e = this.expected;
    if (e && this.code.length > 0 && this.code.length < e.length && e.startsWith(this.code)) {
      t = Math.max(t, Math.min(Math.max(2 * t, t + 3 * this.unitMs()), 4000));
    }
    return t;
  }

  wordGapMs() {
    const u = this.unitMs();
    const cg = this.baseCharGapMs();
    let w;
    if (this.adaptive && this.letterEndU > 0) {
      const floor = Math.max(4 * u * this.tolerance, cg + 1.5 * u);
      const intra = (this.gapsLearned ? this.intraU : 1.0) * u;
      const cap = Math.max(floor, Math.max(7 * intra, 5 * u) * this.tolerance);
      w = Math.max(floor, Math.min(cap, WORD_FACTOR * this.letterEndU * u));
    } else {
      w = Math.max(5 * u * this.tolerance, cg + 2 * u);
    }
    return Math.min(w, Math.min(30 * u, 6000));
  }

  busy() { return this.down || this.charPending || this.wordPending; }

  charGapProgress(now) {
    if (this.down || !this.charPending) return -1;
    return Math.min(1, (now - this.upAt) / this.charGapMs());
  }

  wordGapProgress(now) {
    if (this.down || !this.wordPending) return -1;
    const start = this.baseCharGapMs();
    const span = Math.max(1, this.wordGapMs() - start);
    return Math.max(0, Math.min(1, (now - this.upAt - start) / span));
  }

  keyDown(t) {
    if (this.down) return;
    this.tick(t);
    if (this.adaptive && this.haveUp) {
      const g = t - this.upAt;
      if (g > 0 && g < IDLE_MS && g < Math.max(3 * this.wordGapMs(), 2500)) this.learnGap(g);
    }
    this.down = true;
    this.downAt = t;
  }

  keyUp(t) {
    if (!this.down) return;
    this.down = false;
    const d = t - this.downAt;
    if (d < DEBOUNCE_MS) return;
    this.upAt = t;
    this.haveUp = true;
    const sym = d < this.dashThresholdMs() ? '.' : '-';
    if (this.adaptive) this.learn(d, sym);
    if (this.code.length < this.elems.length) this.elems[this.code.length] = d;
    this.code += sym;
    this.charPending = true;
    this.wordPending = false;
    this.listener.onCodeChanged(this.code);
  }

  tick(now) {
    if (this.down) return;
    if (this.charPending && now - this.upAt >= this.charGapMs()) this.commitChar();
    if (this.wordPending && now - this.upAt >= this.wordGapMs()) {
      this.wordPending = false;
      this.listener.onWordBreak();
    }
  }

  reset() {
    const had = this.code.length > 0;
    this.code = '';
    this.charPending = false; this.wordPending = false;
    this.down = false; this.haveUp = false;
    if (had) this.listener.onCodeChanged('');
  }

  commitChar() {
    if (this.adaptive) this.reclassify();
    const c = this.code;
    this.code = '';
    this.charPending = false;
    this.listener.onCodeChanged('');
    if (c.length >= MorseAlphabet.ERROR_DOTS && !c.includes('-')) {
      this.wordPending = false;
      this.listener.onErrorSign();
      return;
    }
    this.wordPending = true;
    this.listener.onCharacter(c, this.alphabet.decode(c));
  }

  reclassify() {
    const n = Math.min(this.code.length, this.elems.length);
    const th = this.dashThresholdMs();
    let s = '';
    for (let i = 0; i < n; i++) s += this.elems[i] < th ? '.' : '-';
    this.code = s + this.code.slice(n);
  }

  learn(d, sym) {
    const v = sym === '.' ? d : Math.min(d, 2 * this.dashMs);
    this.history[this.historyPos] = v;
    this.historyPos = (this.historyPos + 1) % HISTORY;
    if (this.historyCount < HISTORY) this.historyCount++;
    const fast = 0.25, tie = 0.08;
    if (sym === '.') {
      this.dotMs += fast * (v - this.dotMs);
      this.dashMs += tie * (3 * this.dotMs - this.dashMs);
    } else {
      this.dashMs += fast * (v - this.dashMs);
      this.dotMs += tie * (this.dashMs / 3 - this.dotMs);
    }
    if (this.historyCount >= 3) {
      const s = this.history.slice(0, this.historyCount).sort((a, b) => a - b);
      const k = otsuSplit(s, false);
      const m1 = mean(s, 0, k), m2 = mean(s, k, s.length);
      if (m1 > 0 && m2 >= 1.7 * m1 && m2 <= 6.0 * m1) {
        this.dotMs += 0.5 * (m1 - this.dotMs);
        this.dashMs += 0.5 * (m2 - this.dashMs);
      }
    }
    this.dotMs = clamp(this.dotMs, 1200 / MAX_WPM, 1200 / MIN_WPM);
    this.dashMs = clamp(this.dashMs, 1.6 * this.dotMs, 5.0 * this.dotMs);
  }

  learnGap(g) {
    const u = this.unitMs();
    this.gaps[this.gapPos] = Math.min(g, GAP_CAP_MS) / u;
    this.gapPos = (this.gapPos + 1) % GAP_HISTORY;
    if (this.gapCount < GAP_HISTORY) this.gapCount++;
    if (this.gapCount < GAP_MIN_SAMPLES) return;
    const s = this.gaps.slice(0, this.gapCount).sort((a, b) => a - b);
    const n = s.length;
    let k = this.gapsLearned ? firstAbove(s, this.cutU) : otsuSplit(s, true);
    for (let it = 0; it < 6 && k > 0 && k < n; it++) {
      const nk = firstAbove(s, Math.exp(0.5 * (logMean(s, 0, k) + logMean(s, k, n))));
      if (nk === k) break;
      k = nk;
    }
    const upper = n - k;
    const clear = k >= Math.max(2, Math.ceil(0.25 * n)) && upper >= Math.max(2, Math.ceil(0.15 * n)) && upper <= 0.6 * n;
    const low = clear ? percentile(s, 0, k, 0.5) : 0;
    const high = clear ? percentile(s, k, n, 0.3) : 0;
    const edgeLow = clear ? percentile(s, 0, k, 0.75) : 0;
    const edgeHigh = clear ? percentile(s, k, n, 0.25) : 0;
    if (clear && high >= 1.8 * low && edgeHigh > edgeLow) {
      const cut = Math.min(Math.sqrt(edgeLow * edgeHigh), 2.4 * low);
      if (!this.gapsLearned) {
        this.intraU = low; this.interU = high; this.cutU = cut; this.gapsLearned = true;
      } else {
        const r = 0.3;
        this.intraU += r * (low - this.intraU);
        this.interU += r * (high - this.interU);
        this.cutU += r * (cut - this.cutU);
      }
      this.clampGaps();
    }
    const from = firstAbove(s, this.baseCharGapMs() / u);
    this.letterEndU = n - from >= 4 ? percentile(s, from, n, 0.2) : -1;
  }

  clampGaps() {
    this.intraU = clamp(this.intraU, 0.5, 8.0);
    this.interU = clamp(this.interU, 1.6 * this.intraU, 20.0);
    this.cutU = clamp(this.cutU, this.intraU * 1.1, Math.min(this.interU * 0.9, this.intraU * 2.4));
  }
}

function firstAbove(s, v) { let i = 0; while (i < s.length && s[i] <= v) i++; return i; }
function logMean(s, from, to) {
  let sum = 0;
  for (let i = from; i < to; i++) sum += Math.log(Math.max(1e-3, s[i]));
  return to > from ? sum / (to - from) : 0;
}
function otsuSplit(s, log) {
  const n = s.length;
  const v = log ? s.map((x) => Math.log(Math.max(1e-3, x))) : s;
  let total = 0;
  for (const x of v) total += x;
  let left = 0, best = -1, split = 1;
  for (let k = 1; k < n; k++) {
    left += v[k - 1];
    const a = left / k, b = (total - left) / (n - k);
    const score = k * (n - k) * (b - a) * (b - a);
    if (score > best) { best = score; split = k; }
  }
  return split;
}
function mean(s, from, to) { let sum = 0; for (let i = from; i < to; i++) sum += s[i]; return to > from ? sum / (to - from) : 0; }
function percentile(s, from, to, p) {
  const n = to - from;
  if (n <= 0) return 0;
  const pos = p * (n - 1);
  const i = Math.floor(pos);
  const f = pos - i;
  const a = s[from + i], b = s[from + Math.min(n - 1, i + 1)];
  return a + (b - a) * f;
}

// ------------------------------------------------------------------ word lists

const split = (s) => Object.freeze(s.trim().split(/\s+/));

export const WordLists = {
  POLISH: split(`na to że do co po za od go ja ty on my wy mi ci mu tu ta te bo by ma są no aż ok we ze im
    nie się jak tak ale już czy dla tam ten kto coś nic raz dwa trzy dom kot las oko nos sen rok syn pan
    kod ser sok sto lód lot cel mąż ząb gra ryż koc bok rak mak ton tor mit noc ono ona oni one mam jem
    idę mój pod nad bez lub też ich jej nas was nam wam być pić żyć lew osa sum mur maj eter test stop
    start plan port most znak mapa mowa czas dziś rano lato zima pies koń kura ptak wilk lis jeż mysz
    żaba wąż sowa ręka noga oko ucho usta głowa serce twarz palec plecy matka ojciec córka brat siostra
    syn mama tata dziadek babcia wujek ciocia dziecko ludzie kobieta człowiek kolega sąsiad lekarz
    praca biuro firma sklep bank cena telefon radio antena sygnał fala stacja słowo zdanie język nauka
    szkoła lekcja teraz potem jutro wczoraj wieczór zawsze nigdy często rzadko szybko wolno dobrze źle
    bardzo trochę dużo mało wszystko nikt każdy inny sam razem obok przed przez między gdzie kiedy
    dlaczego jaki który ile jeden cztery pięć sześć siedem osiem dziesięć tysiąc pierwszy drugi ostatni
    chleb mleko masło jajko mięso ryba zupa kawa herbata piwo wino obiad kolacja jabłko gruszka śliwka
    wiśnia klucz drzwi okno stół krzesło łóżko lampa zegar książka gazeta papier ołówek pomoc ratunek
    uwaga koniec początek odbiór odpowiedź pytanie prośba dziękuję proszę witam dzięki zdrowie pogoda
    burza mgła deszcz śnieg wiatr słońce niebo ziemia morze rzeka góra pole miasto wieś droga statek
    łódź auto pociąg samolot rower spacer podróż wakacje urlop hotel kompas namiot plecak ognisko
    gwiazda księżyc planeta świat kraj polska europa miłość radość strach nadzieja pamięć myśl pomysł
    szansa siła moc energia prąd bateria kabel dioda przycisk klawisz kropka kreska morse alfabet litera
    cyfra numer adres imię wiek rodzina spotkanie rozmowa kontakt łączność zasięg nadajnik odbiornik
    mikrofon głośnik raport jestem jesteś jest masz chcę mogę muszę wiem jadę widzę słyszę mówię piszę
    czytam robię daj weź chodź czekaj patrz słuchaj powtórz cześć hej dobry zły nowy stary mały duży
    biały czarny zimno ciepło gorąco cicho głośno jasno ciemno łatwo trudno pięknie ładnie szczęście
    uśmiech przygoda odwaga wolność pokój kapitan żołnierz pilot marynarz kierowca kucharz uczeń student
    technik mechanik rolnik krowa świnia owca koza kaczka gęś orzeł bocian wróbel drzewo kwiat trawa liść
    kamień piasek skała wyspa plaża jezioro staw źródło chmura tęcza piorun mróz upał woda ogień kolor
    zielony czerwony żółty szary muzyka piosenka film zabawa sport piłka wtorek środa czwartek piątek
    sobota niedziela luty marzec kwiecień czerwiec lipiec sierpień wrzesień listopad grudzień styczeń
    północ południe wschód zachód lewo prawo dół przód tył blisko daleko wysoko nisko sygnały odbiór
    wiadomość nadawanie dobranoc zero jedynka dwójka trójka para gość gra sen tak nie halo witaj
    baza akcja misja kurs mapa tlen paliwo silnik żagiel kotwica fala burza latarnia brzeg`),
  ENGLISH: split(`the and you that was for are with his they one have this from had not but what some can out other
    were all there when use your how said each she which time will way about many then them write would
    like these her long make thing see him two has look more day could come did number sound most people
    over know water than call first who may down side been now find any new work part take get place
    made live where after back little only round man year came show every good give our under name very
    through just form much great think say help low line before turn same mean move right boy old too
    does tell set three want air well also play small end put home read hand port large spell add even
    land here must big high such follow act why ask men change went light kind off need house picture
    try again animal point mother world near build self earth father head stand own page should country
    found answer school grow study still learn plant cover food sun four thought let keep eye never last
    door between city tree cross since hard start might story saw far sea draw left late run while press
    close night real life few stop open seem together next white begin got walk example paper often
    always music those both mark book letter until mile river car feet care second group carry took rain
    eat room friend began idea fish mountain north once base hear horse cut sure watch color face wood
    main enough girl young ready above ever red list feel talk bird soon body dog family leave song
    measure state black short class wind question happen ship area half rock order fire south problem
    piece told knew pass farm top whole king size heard best hour better true during hundred remember
    step early hold west ground reach fast five sing listen six table travel less morning ten simple war
    slow love person money road map rule cold voice fall power town fine fly unit lead dark machine note
    wait plan star box field rest able done drive front teach week green quick sleep warm free minute
    strong mind clear fact street lot nothing course stay full force blue deep moon island foot test boat
    gold plane age dry laugh check game shape yes hot snow bed bring sit east radio signal code key`),
  HAM: split(`CQ DE K KN AR SK BK R RR TU TNX FB OM YL HI ES UR RST 599 5NN 73 88 QTH QRZ QSL QSO QRM QRN QRP QRO QRT
    QRV QRX QSB QSY QRL QRS QRQ QSK NAME OP RIG ANT PWR WX PSE AGN CFM CUL CU DR GA GE GM GN GL HR HW NR
    OK RPT SIG SRI TEST VY WKD WPM ABT ALL BURO CONDX DX FER HPE INFO MNI NIL PARIS SOS POTA SOTA TEMP
    BAND KEY CW SSB FM AM QRG QRK QSA LOG SP SQ SN HF VHF UHF DIPOLE YAGI`),

  forSource(source) {
    switch (source) {
      case 'ENGLISH': return WordLists.ENGLISH;
      case 'HAM': return WordLists.HAM;
      case 'MIXED': return [...WordLists.POLISH, ...WordLists.ENGLISH, ...WordLists.HAM];
      default: return WordLists.POLISH;
    }
  },
};

// ------------------------------------------------------------------ trainer (lessons of 10 varied tasks)

export const Kind = { INTRO: 'INTRO', SEND_CHAR: 'SEND_CHAR', SEND_WORD: 'SEND_WORD', LISTEN_CHOOSE: 'LISTEN_CHOOSE', LISTEN_SEND: 'LISTEN_SEND' };
export const Source = { POLISH: 'POLISH', ENGLISH: 'ENGLISH', HAM: 'HAM', MIXED: 'MIXED' };
const SOURCE_ORD = { POLISH: 0, ENGLISH: 1, HAM: 2, MIXED: 3 };

export function sends(t) { return t.kind === Kind.SEND_CHAR || t.kind === Kind.SEND_WORD || t.kind === Kind.LISTEN_SEND; }
export function listens(t) { return t.kind === Kind.LISTEN_CHOOSE || t.kind === Kind.LISTEN_SEND; }

/** Seeded PRNG (mulberry32) — deterministic in tests. */
export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    nextDouble: next,
    nextInt: (n) => Math.floor(next() * n),
    nextBoolean: () => next() < 0.5,
    shuffle(arr) { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; },
  };
}

class Stat {
  constructor() { this.attempts = 0; this.correct = 0; this.bits = 0; this.count = 0; this.msPerUnit = 0; }
  push(ok) {
    this.attempts++;
    if (ok) this.correct++;
    this.bits = ((this.bits << 1) | (ok ? 1 : 0)) & 0x3ff;
    if (this.count < 10) this.count++;
  }
  recent() {
    if (this.count === 0) return 0;
    let b = this.bits & ((1 << this.count) - 1), ones = 0;
    while (b) { ones += b & 1; b >>= 1; }
    return ones / this.count;
  }
}

const T_LETTERS = 'ETANIMOSRKDWUZCYPLGJBHFVXQ';
const T_DIGITS = '1234567890';
const T_POLISH = 'ĄĘÓŁŚŻĆŃŹ';
const T_PUNCT = '.,?/=';
const CALL_PREFIXES = ['SP', 'SQ', 'SO', 'SN', 'HF', '3Z'];
const HISTORY_MAX = 40;

function similarity(a, b) {
  if (a == null || b == null) return 99;
  let d = Math.abs(a.length - b.length) * 2;
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) d++;
  return d;
}

export class Trainer {
  static TIME_AUTO = 0;
  static TIME_ALWAYS = 1;
  static TIME_OFF = 2;
  static MIN_WPM = 4;
  static MAX_WPM = 45;
  static INTRO_REPEATS = 3;
  static LESSON_TASKS = 10;
  static TIMED_FROM_LESSON = 4;

  constructor(polish, punctuation, source, seed) {
    this.rng = makeRng(seed == null ? Date.now() : seed);
    this.order = [];
    this.timeMode = Trainer.TIME_AUTO;
    this.unlocked = 2;
    this.introduced = 0;
    this.wpm = 8;
    this.lessonsDone = 0;
    this.dayStreak = 0;
    this.lastDay = -1;
    this.bestSprint = 0;
    this.totalMs = 0;
    this.tasksDone = 0;
    this.tasksOk = 0;
    this.streak = 0;
    this.stats = new Map();
    this.history = [];
    this.lessonChars = 0; this.lessonCharsOk = 0; this.lessonTimed = 0; this.lessonOnTime = 0; this.lessonMs = 0;
    this.lastText = '';
    this.lessonWords = new Set();
    this.wordCache = null; this.cacheKey = -1;
    this.poolLimit = -1;
    this.configure(polish, punctuation, source || Source.POLISH);
  }

  configure(polish, punctuation, source) {
    this.polish = !!polish;
    this.source = source;
    this.order = [...T_LETTERS, ...T_DIGITS];
    if (polish) this.order.push(...T_POLISH);
    if (punctuation) this.order.push(...T_PUNCT);
    this.unlocked = Math.max(2, Math.min(this.unlocked, this.order.length));
    this.introduced = Math.min(this.introduced, this.unlocked);
    this.wordCache = null;
  }

  setTimeMode(mode) { this.timeMode = Math.max(Trainer.TIME_AUTO, Math.min(Trainer.TIME_OFF, mode)); }

  total() { return this.order.length; }
  unlockedSet() { return new Set(this.order.slice(0, this.unlocked)); }
  newest() { return this.order[this.unlocked - 1]; }
  upcoming() { return this.unlocked < this.order.length ? this.order[this.unlocked] : null; }
  pendingIntro() { return this.order.slice(this.introduced, this.unlocked); }
  setWpm(w) { this.wpm = Math.max(Trainer.MIN_WPM, Math.min(Trainer.MAX_WPM, w)); }
  currentDayStreak(today) { return this.lastDay >= today - 1 ? this.dayStreak : 0; }
  accuracy() { return this.tasksDone === 0 ? -1 : this.tasksOk / this.tasksDone; }

  charAccuracy(symbol) {
    const s = this.stats.get(symbol);
    return !s || s.count === 0 ? -1 : s.recent();
  }

  charInfo() {
    return this.order.map((c, i) => {
      const s = this.stats.get(c);
      return {
        symbol: c,
        unlocked: i < this.unlocked,
        attempts: s ? s.attempts : 0,
        recent: !s || s.count === 0 ? -1 : s.recent(),
        wpm: !s || s.msPerUnit <= 0 ? -1 : 1200 / s.msPerUnit,
      };
    });
  }

  weakest(max) {
    const list = [];
    for (let i = 0; i < this.unlocked; i++) {
      const s = this.stats.get(this.order[i]);
      if (s && s.count >= 3 && s.recent() < 0.85) list.push(this.order[i]);
    }
    list.sort((a, b) => this.stats.get(a).recent() - this.stats.get(b).recent());
    return list.slice(0, max);
  }

  setUnlocked(n) {
    this.unlocked = Math.max(2, Math.min(n, this.order.length));
    this.introduced = this.unlocked;
    this.wordCache = null;
  }

  resetProgress() {
    this.unlocked = 2; this.introduced = 0; this.wpm = 8; this.lessonsDone = 0; this.dayStreak = 0; this.lastDay = -1;
    this.bestSprint = 0; this.totalMs = 0; this.tasksDone = 0; this.tasksOk = 0; this.streak = 0;
    this.stats.clear(); this.history = []; this.wordCache = null;
  }

  timedLessons() {
    return this.timeMode === Trainer.TIME_ALWAYS || (this.timeMode === Trainer.TIME_AUTO && this.lessonsDone + 1 >= Trainer.TIMED_FROM_LESSON);
  }

  task(kind, text, options, timed, hint) { return { kind, text, options: options || null, timed: !!timed, hint: !!hint }; }

  buildLesson() {
    this.lessonChars = 0; this.lessonCharsOk = 0; this.lessonTimed = 0; this.lessonOnTime = 0; this.lessonMs = 0;
    this.lessonWords.clear();
    const fresh = this.order.slice(this.introduced, Math.min(this.unlocked, this.introduced + 2));
    const timed = this.timedLessons();
    const tasks = [];
    let plan;
    if (fresh.length >= 2) {
      const [a, b] = fresh;
      tasks.push(this.intro(a), this.sendChar(a, true, false), this.intro(b), this.sendChar(b, true, false), this.listenChoose(b),
        this.sendChar(a, false, timed), this.sendChar(b, false, timed), this.listenChoose(a),
        this.task(Kind.SEND_WORD, this.pickWord(b), null, timed, false));
      plan = [Kind.SEND_CHAR];
    } else if (fresh.length === 1) {
      const x = fresh[0];
      tasks.push(this.intro(x), this.sendChar(x, true, false), this.listenChoose(x), this.sendChar(x, false, timed),
        this.task(Kind.SEND_WORD, this.pickWord(x), null, timed, false));
      plan = [Kind.SEND_CHAR, Kind.LISTEN_SEND, Kind.SEND_WORD, Kind.LISTEN_CHOOSE, Kind.SEND_WORD];
    } else {
      plan = [Kind.SEND_WORD, Kind.LISTEN_CHOOSE, Kind.SEND_CHAR, Kind.SEND_WORD, Kind.LISTEN_SEND,
        Kind.SEND_WORD, Kind.SEND_CHAR, Kind.LISTEN_CHOOSE, Kind.SEND_WORD, Kind.LISTEN_SEND];
    }
    const focus = fresh.length ? fresh[fresh.length - 1] : null;
    for (let i = 0; tasks.length < Trainer.LESSON_TASKS; i++) {
      let k = plan[i % plan.length];
      if (k === Kind.LISTEN_SEND && this.unlocked < 5) k = Kind.SEND_CHAR;
      const f = focus != null && this.rng.nextDouble() < 0.6 ? focus : null;
      switch (k) {
        case Kind.SEND_CHAR: tasks.push(this.sendChar(this.pickChar(this.lastText, f), false, timed)); break;
        case Kind.LISTEN_CHOOSE: tasks.push(this.listenChoose(this.pickChar(this.lastText, f))); break;
        case Kind.LISTEN_SEND: tasks.push(this.task(Kind.LISTEN_SEND, this.pickWord(f), null, timed, false)); break;
        default: tasks.push(this.task(Kind.SEND_WORD, this.pickWord(f), null, timed, false)); break;
      }
      this.lastText = tasks[tasks.length - 1].text;
    }
    return { number: this.lessonsDone + 1, newChars: fresh, tasks };
  }

  intro(c) { return this.task(Kind.INTRO, c, null, false, true); }

  sendChar(c, hint, timed) {
    this.lastText = c;
    const h = hint || this.freshChar(c);
    return this.task(Kind.SEND_CHAR, c, null, timed && !h, h);
  }

  freshChar(c) { const s = this.stats.get(c); return !s || s.attempts < 3; }

  listenChoose(answer) {
    const pool = this.order.slice(0, this.unlocked).filter((x) => x !== answer);
    const code = MorseAlphabet.codeOfAny(answer);
    this.rng.shuffle(pool);
    pool.sort((a, b) => similarity(code, MorseAlphabet.codeOfAny(a)) - similarity(code, MorseAlphabet.codeOfAny(b)));
    const n = Math.min(3, pool.length);
    const opts = pool.slice(0, n);
    if (pool.length > 4 && this.rng.nextBoolean()) opts[n - 1] = pool[n + this.rng.nextInt(pool.length - n)];
    opts.push(answer);
    this.rng.shuffle(opts);
    this.lastText = answer;
    return this.task(Kind.LISTEN_CHOOSE, answer, opts, false, false);
  }

  timeLimitMs(t, a) {
    if (!t.timed || !sends(t)) return 0;
    const u = 1200 / this.wpm;
    const reaction = Math.max(700, 1800 - 40 * this.wpm);
    return Math.round(reaction + Timing.textUnits(a, t.text) * u * 1.6);
  }

  recordChar(expected, ok, msPerUnit = -1) {
    let s = this.stats.get(expected);
    if (!s) { s = new Stat(); this.stats.set(expected, s); }
    s.push(ok);
    if (ok && msPerUnit > 0) {
      const v = Math.max(15, Math.min(1500, msPerUnit));
      s.msPerUnit = s.msPerUnit <= 0 ? v : s.msPerUnit + 0.3 * (v - s.msPerUnit);
    }
    this.lessonChars++;
    if (ok) this.lessonCharsOk++;
  }

  /** r: { correct, timedOut, timeRatio (-1 = untimed), ms } → change of target WPM */
  finishTask(t, r) {
    const before = this.wpm;
    this.lessonMs += Math.max(0, r.ms || 0);
    this.totalMs += Math.max(0, r.ms || 0);
    if (t.kind === Kind.INTRO) {
      const idx = this.order.indexOf(t.text);
      if (idx >= 0) this.introduced = Math.max(this.introduced, Math.min(this.unlocked, idx + 1));
      return 0;
    }
    if (t.kind === Kind.LISTEN_CHOOSE) this.recordChar(t.text, r.correct);
    this.tasksDone++;
    if (r.correct) { this.tasksOk++; this.streak++; } else this.streak = 0;
    if (t.timed && sends(t)) {
      this.lessonTimed++;
      if (!r.timedOut) this.lessonOnTime++;
      const ratio = r.timeRatio == null ? -1 : r.timeRatio;
      if (r.correct && !r.timedOut) this.setWpm(this.wpm + (ratio < 0 ? 0.3 : Math.max(0.05, Math.min(0.6, 0.9 - ratio))));
      else this.setWpm(this.wpm - (r.timedOut ? 1.0 : 0.6));
    }
    return this.wpm - before;
  }

  skip(t) {
    this.streak = 0;
    if (t.kind === Kind.INTRO) this.finishTask(t, { correct: true, timedOut: false, timeRatio: -1, ms: 0 });
  }

  finishLesson(today) {
    const res = { number: this.lessonsDone + 1, accuracy: 0, stars: 1, wpm: this.wpm, ms: this.lessonMs, unlocked: null, allUnlocked: false, needAccuracy: false };
    const acc = this.lessonChars === 0 ? 1 : this.lessonCharsOk / this.lessonChars;
    res.accuracy = Math.round(acc * 100);
    const onTime = this.lessonTimed === 0 || this.lessonOnTime >= 0.7 * this.lessonTimed;
    res.stars = acc >= 0.95 && onTime ? 3 : acc >= 0.85 ? 2 : 1;
    this.lessonsDone++;
    if (this.lastDay !== today) {
      this.dayStreak = this.lastDay === today - 1 ? this.dayStreak + 1 : 1;
      this.lastDay = today;
    }
    if (this.introduced >= this.unlocked && this.unlocked < this.order.length) {
      const s = this.stats.get(this.newest());
      const newestOk = s && s.count >= 4 && s.recent() >= 0.8;
      if (acc >= 0.85 && newestOk) {
        this.unlocked++;
        this.wordCache = null;
        res.unlocked = this.newest();
      } else res.needAccuracy = acc < 0.85;
    }
    res.allUnlocked = this.unlocked >= this.order.length;
    this.history.push({ day: today, accuracy: res.accuracy, wpm: this.wpm, stars: res.stars });
    while (this.history.length > HISTORY_MAX) this.history.shift();
    return res;
  }

  sprintTask() {
    this.poolLimit = Math.max(2, this.introduced);
    try {
      let t;
      if (this.pool() < 5 || this.rng.nextDouble() < 0.35) t = this.task(Kind.SEND_CHAR, this.pickChar(this.lastText, null), null, false, false);
      else {
        let w = this.pickWord(null);
        for (let i = 0; i < 4 && w.length > 4; i++) w = this.pickWord(null);
        t = this.task(Kind.SEND_WORD, w, null, false, false);
      }
      this.lastText = t.text;
      return t;
    } finally {
      this.poolLimit = -1;
    }
  }

  recordSprint(score, ms) {
    this.totalMs += Math.max(0, ms);
    if (score > this.bestSprint) { this.bestSprint = score; return true; }
    return false;
  }

  pool() { return this.poolLimit > 0 ? Math.min(this.poolLimit, this.unlocked) : this.unlocked; }

  pickChar(avoid, focus) {
    const n = this.pool();
    const w = new Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const c = this.order[i];
      const s = this.stats.get(c);
      let weight = 1;
      if (!s || s.count < 3) weight += 2;
      else weight += 5 * (1 - s.recent());
      if (i === n - 1) weight += 2.5;
      else if (i === n - 2) weight += 1;
      if (c === focus) weight += 6;
      if (c === avoid && n > 2) weight *= 0.15;
      w[i] = weight;
      sum += weight;
    }
    let r = this.rng.nextDouble() * sum;
    for (let i = 0; i < n; i++) { r -= w[i]; if (r <= 0) return this.order[i]; }
    return this.order[n - 1];
  }

  pickWord(focusChar) {
    const focus = focusChar != null ? focusChar : this.rng.nextDouble() < 0.5 ? this.order[this.pool() - 1] : this.pickChar(null, null);
    if ((this.source === Source.HAM || this.source === Source.MIXED) && this.rng.nextDouble() < 0.25) {
      const call = this.callsign();
      if (call) return call;
    }
    const words = this.eligibleWords();
    const withFocus = words.filter((w) => w.includes(focus));
    const strict = focusChar != null;
    if (words.length >= 6 && (!strict || withFocus.length)) {
      let pool = words;
      if ((strict || this.rng.nextDouble() < 0.7) && (withFocus.length >= 2 || strict)) pool = withFocus;
      for (let tries = 0; tries < 8; tries++) {
        const w = pool[this.rng.nextInt(pool.length)];
        if (w !== this.lastText && !this.lessonWords.has(w)) { this.lessonWords.add(w); return w; }
      }
      const w = pool[this.rng.nextInt(pool.length)];
      this.lessonWords.add(w);
      return w;
    }
    const len = 2 + this.rng.nextInt(Math.min(3, Math.max(1, Math.floor(this.pool() / 3))));
    const at = this.rng.nextInt(len);
    let out = '';
    for (let i = 0; i < len; i++) out += i === at ? focus : this.pickChar(null, null);
    return out;
  }

  unlockedChars() {
    const set = new Set();
    for (let i = 0; i < this.pool(); i++) if (this.order[i].length === 1) set.add(this.order[i]);
    return set;
  }

  eligibleWords() {
    const key = this.pool() * 16 + SOURCE_ORD[this.source] * 2 + (this.polish ? 1 : 0);
    if (this.wordCache && this.cacheKey === key) return this.wordCache;
    const set = this.unlockedChars();
    const maxLen = Math.min(8, 2 + Math.floor(this.pool() / 4));
    const out = new Set();
    for (const raw of WordLists.forSource(this.source)) {
      const w = this.present(raw, set);
      if (w.length < 2 || w.length > maxLen) continue;
      if ([...w].every((c) => set.has(c))) out.add(w);
    }
    this.wordCache = [...out];
    this.cacheKey = key;
    return this.wordCache;
  }

  present(raw, set) {
    let out = '';
    for (let c of raw.toUpperCase()) {
      if (MorseAlphabet.isPolishLetter(c) && !(this.polish && set.has(c))) c = MorseAlphabet.stripPolish(c);
      out += c;
    }
    return out;
  }

  callsign() {
    const set = this.unlockedChars();
    const digits = [...set].filter((c) => c >= '0' && c <= '9').sort();
    const letters = [...set].filter((c) => c >= 'A' && c <= 'Z').sort();
    if (!digits.length || letters.length < 4) return null;
    const prefixes = CALL_PREFIXES.filter((p) => set.has(p[0]) && set.has(p[1]));
    if (!prefixes.length) return null;
    let s = prefixes[this.rng.nextInt(prefixes.length)] + digits[this.rng.nextInt(digits.length)];
    const suffix = 1 + this.rng.nextInt(3);
    for (let i = 0; i < suffix; i++) s += letters[this.rng.nextInt(letters.length)];
    return s;
  }

  toJSON() {
    const stats = {};
    for (const [k, s] of this.stats) stats[k] = [s.attempts, s.correct, s.bits, s.count, Math.round(s.msPerUnit)];
    return {
      v: 1, u: this.unlocked, i: this.introduced, w: this.wpm, l: this.lessonsDone, ds: this.dayStreak, ld: this.lastDay,
      bs: this.bestSprint, tm: this.totalMs, td: this.tasksDone, to: this.tasksOk, st: this.streak, s: stats,
      h: this.history.map((h) => [h.day, h.accuracy, Math.round(h.wpm * 10), h.stars]),
    };
  }

  load(d) {
    if (!d || d.v !== 1) return;
    try {
      const num = (v, def) => (typeof v === 'number' && isFinite(v) ? v : def);
      const stats = new Map();
      for (const [k, a] of Object.entries(d.s || {})) {
        const s = new Stat();
        [s.attempts, s.correct, s.bits, s.count, s.msPerUnit] = a.map((x) => num(x, 0));
        s.count = Math.min(10, s.count);
        stats.set(k, s);
      }
      const hist = (d.h || []).map((a) => ({ day: num(a[0], 0), accuracy: num(a[1], 0), wpm: num(a[2], 80) / 10, stars: num(a[3], 1) }));
      this.unlocked = Math.max(2, Math.min(num(d.u, 2), this.order.length));
      this.introduced = Math.max(0, Math.min(num(d.i, 0), this.unlocked));
      this.setWpm(num(d.w, 8));
      this.lessonsDone = num(d.l, 0); this.dayStreak = num(d.ds, 0); this.lastDay = num(d.ld, -1);
      this.bestSprint = num(d.bs, 0); this.totalMs = num(d.tm, 0); this.tasksDone = num(d.td, 0);
      this.tasksOk = num(d.to, 0); this.streak = num(d.st, 0);
      this.stats = stats;
      this.history = hist.slice(-HISTORY_MAX);
      this.wordCache = null;
    } catch (e) {
      // corrupted save — keep current state
    }
  }
}
