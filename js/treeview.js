/*!
Required Notice: Copyright 2026 Kacper (KWH), https://morse.gamestheory.org/
License: PolyForm Noncommercial 1.0.0, https://github.com/caspar-11-code/morse-trainer/blob/main/LICENSE
*/
// Canvas rendering of the Morse tree (port of MorseTreeView): edges coloured by element (ink = dot, red = dash),
// highlighter band on the current path (yellow) and the hint (green), dimmed nodes in progress mode, flash on commit.
import { MorseTree, Category } from './core.js?v=10';

const FLASH_MS = 520;

function hexToRgb(h) {
  h = h.trim();
  if (h.startsWith('rgb')) { const m = h.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2] }; }
  if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  const n = parseInt(h.slice(1, 7), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
const rgba = (c, a) => `rgba(${c.r},${c.g},${c.b},${a})`;
const mix = (a, b, k) => ({ r: Math.round(a.r + (b.r - a.r) * k), g: Math.round(a.g + (b.g - a.g) * k), b: Math.round(a.b + (b.b - a.b) * k) });

export class TreeView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.entries = [];
    this.tree = null;
    this.active = '';
    this.hint = null;
    this.demo = null;
    this.keyDown = false;
    this.learned = null;
    this.upcoming = null;
    this.flashCode = null;
    this.flashColor = 'good';
    this.flashStart = -1;
    this.alpha = 1;
    this.night = false;
    this.raf = 0;
    this.readColors();
    new ResizeObserver(() => { this.tree = null; this.draw(); }).observe(canvas);
  }

  readColors() {
    const cs = getComputedStyle(document.documentElement);
    const g = (n) => hexToRgb(cs.getPropertyValue(n) || '#000');
    this.c = {
      surface: g('--surface'), line: g('--line'), text: g('--text'), text2: g('--text2'), dot: g('--dot'), dash: g('--dash'),
      accent: g('--accent'), mark: g('--mark'), good: g('--good'), bad: g('--bad'), blue: g('--blue'), violet: g('--violet'), ink: g('--ink-on-mark'),
    };
    this.night = document.documentElement.dataset.theme === 'dark';
    this.draw();
  }

  setEntries(list) { this.entries = list.slice(); this.tree = null; this.draw(); }
  set(field, value) { if (this[field] !== value) { this[field] = value; this.draw(); } }
  setActiveCode(c) { this.set('active', c || ''); }
  setHintCode(c) { this.set('hint', c || null); }
  setDemoCode(c) { this.set('demo', c || null); }
  setKeyDown(d) { this.set('keyDown', !!d); }
  setAlpha(a) { this.set('alpha', a); }
  setProgress(learnedSet, next) { this.learned = learnedSet ? new Set(learnedSet) : null; this.upcoming = next || null; this.draw(); }
  flash(code, color) { this.flashCode = code; this.flashColor = color; this.flashStart = performance.now(); this.draw(); }

  draw() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
  }

  ensureTree(w, h) {
    if (this.tree) return true;
    const inset = 8;
    const iw = w - 2 * inset, ih = h - 2 * inset;
    if (iw <= 0 || ih <= 0 || !this.entries.length) return false;
    const tree = MorseTree.build(this.entries, iw / ih);
    let cw = iw / tree.columns(), ch = ih / tree.rows();
    const maxRatio = 1.35;
    if (ch > cw * maxRatio) ch = cw * maxRatio;
    if (cw > ch * maxRatio) cw = ch * maxRatio;
    this.tree = tree;
    this.cw = cw; this.ch = ch; this.cell = Math.min(cw, ch);
    this.ox = inset + (iw - cw * tree.columns()) / 2 - tree.minX * cw;
    this.oy = inset + (ih - ch * tree.rows()) / 2;
    return true;
  }

  cx(n) { return this.ox + (n.x + 0.5) * this.cw; }
  cy(n) { return this.oy + (n.y + 0.5) * this.ch; }
  dim(n) { return this.learned && n.label != null && !this.learned.has(n.label) && n.label !== this.upcoming; }

  render() {
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.tree = null;
    }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!this.ensureTree(w, h)) return;
    g.globalAlpha = this.alpha;
    const C = this.c, cell = this.cell, tree = this.tree;
    const now = performance.now();
    const flashT = this.flashStart < 0 ? 1 : (now - this.flashStart) / FLASH_MS;
    const flashing = flashT < 1 && this.flashCode != null;
    const path = this.active || this.demo || '';
    g.lineCap = 'round';
    g.lineJoin = 'round';

    // highlighter bands
    g.lineWidth = cell * 0.44;
    if (this.hint) {
      g.strokeStyle = rgba(C.good, this.night ? 0.3 : 0.22);
      for (const n of tree.nodes) if (this.hint.startsWith(n.code)) this.line(n);
    }
    if (path) {
      g.strokeStyle = rgba(C.mark, this.night ? 0.55 : 0.62);
      for (const n of tree.nodes) if (path.startsWith(n.code)) this.line(n);
    }
    // edges in element colour
    const idleW = Math.max(1.3, cell * 0.035), activeW = Math.max(2.2, cell * 0.07);
    for (const n of tree.nodes) {
      const onPath = path && path.startsWith(n.code);
      const dash = n.code.endsWith('-');
      let a = onPath ? 1 : dash ? 0.5 : 0.32;
      if (this.dim(n)) a *= 0.45;
      g.strokeStyle = rgba(dash ? C.dash : C.dot, a);
      g.lineWidth = onPath ? activeW : idleW;
      this.line(n);
    }
    this.drawRoot();
    for (const n of tree.nodes) this.drawNode(n, path, flashing ? flashT : 1);

    if (this.active && !tree.find(this.active)) {
      const d = tree.deepest(this.active);
      const x = this.cx(d) + cell * 0.42, y = this.cy(d) - cell * 0.42, r = cell * 0.24;
      g.fillStyle = rgba(C.bad, 1);
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = rgba(C.surface, 1);
      g.font = `700 ${cell * 0.32}px "Noto Serif", Georgia, serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('?', x, y + cell * 0.01);
    }
    if (flashing) {
      const f = tree.find(this.flashCode) || tree.deepest(this.flashCode);
      g.lineWidth = cell * 0.07;
      g.strokeStyle = rgba(C[this.flashColor] || C.good, 1 - flashT);
      g.beginPath(); g.arc(this.cx(f), this.cy(f), cell * (0.42 + 0.55 * flashT), 0, Math.PI * 2); g.stroke();
      this.draw();
    }
    g.globalAlpha = 1;
  }

  line(n) {
    const g = this.ctx;
    g.beginPath();
    g.moveTo(this.cx(n.parent), this.cy(n.parent));
    g.lineTo(this.cx(n), this.cy(n));
    g.stroke();
  }

  drawRoot() {
    const g = this.ctx, C = this.c, cell = this.cell, r0 = this.tree.root;
    const x = this.cx(r0), y = this.cy(r0);
    const lit = this.keyDown || !!this.active;
    const col = lit ? C.accent : C.text;
    g.fillStyle = rgba(col, 1);
    g.beginPath(); g.arc(x, y, cell * 0.11, 0, Math.PI * 2); g.fill();
    g.strokeStyle = rgba(col, lit ? 1 : 0.8);
    g.lineWidth = cell * 0.055;
    for (const r of [cell * 0.22, cell * 0.34]) {
      g.beginPath(); g.arc(x, y, r, (-40 * Math.PI) / 180, (40 * Math.PI) / 180); g.stroke();
      g.beginPath(); g.arc(x, y, r, (140 * Math.PI) / 180, (220 * Math.PI) / 180); g.stroke();
    }
  }

  drawNode(n, path, flashT) {
    const g = this.ctx, C = this.c, cell = this.cell;
    const x = this.cx(n), y = this.cy(n);
    const small = n.label == null;
    const dash = n.code.endsWith('-');
    let bw, bh;
    if (dash) {
      const lw = cell * (small ? 0.36 : 0.84), sw = cell * (small ? 0.16 : 0.58);
      bw = n.horizontal ? lw : sw; bh = n.horizontal ? sw : lw;
    } else {
      bw = bh = cell * (small ? 0.2 : 0.66);
    }
    const radius = Math.min(bw, bh) / 2;
    const sym = dash ? C.dash : C.dot;
    const onPath = path && path.startsWith(n.code);
    const current = onPath && path.length === n.code.length;
    const hintTarget = this.hint && this.hint.startsWith(n.code) && this.hint.length === n.code.length;
    const faded = this.dim(n);
    const next = n.label != null && n.label === this.upcoming;
    const rr = () => { g.beginPath(); g.roundRect(x - bw / 2, y - bh / 2, bw, bh, radius); };

    if (small) {
      g.fillStyle = rgba(sym, onPath ? 1 : faded ? 0.25 : 0.55);
      rr(); g.fill();
      return;
    }
    let fill = dash ? mix(C.surface, C.dash, this.night ? 0.16 : 0.09) : C.surface;
    let stroke = sym;
    let text = n.category === Category.DIGIT ? C.blue : n.category === Category.POLISH ? C.violet : C.text;
    let sw = Math.max(1.2, cell * 0.045);
    if (hintTarget) { fill = mix(C.surface, C.good, 0.2); stroke = C.good; sw *= 1.6; }
    if (next) { fill = mix(C.surface, C.mark, 0.55); sw *= 1.5; }
    if (current) { fill = C.mark; stroke = C.text; text = C.ink; sw *= 1.6; }
    else if (onPath) { fill = mix(C.surface, C.mark, this.night ? 0.35 : 0.5); sw *= 1.3; }
    if (flashT < 1 && n.code === this.flashCode) {
      const k = 1 - flashT, fc = C[this.flashColor] || C.good;
      fill = mix(fill, fc, k); stroke = mix(stroke, fc, k); text = mix(text, C.surface, k);
    }
    const a = faded ? 0.3 : 1;
    g.fillStyle = rgba(fill, a); rr(); g.fill();
    g.strokeStyle = rgba(stroke, a); g.lineWidth = sw; rr(); g.stroke();
    g.fillStyle = rgba(text, a);
    g.font = `700 ${cell * (n.label.length > 1 ? 0.28 : 0.4)}px "Noto Serif", Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(n.label, x, y + cell * 0.02);
  }
}
