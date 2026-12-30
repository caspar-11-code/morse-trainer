/*!
Required Notice: Copyright 2026 Kacper (KWH), https://morse.gamestheory.org/
License: PolyForm Noncommercial 1.0.0, https://github.com/caspar-11-code/morse-trainer/blob/main/LICENSE
*/
// Morse Trainer, web app entry: key input (pointer / touch / Space), send mode, views, settings, stats, persistence.
// Every import carries the same ?v= as in index.html, so a browser never mixes modules from two releases.
import { MorseAlphabet, KeyerDecoder, Trainer, Timing } from './core.js?v=14';
import { ToneEngine } from './audio.js?v=14';
import { TreeView } from './treeview.js?v=14';
import { TrainingController, escapeHtml, HINTS_AFTER_ERROR } from './training.js?v=14';
import { t, setLang, getLang, detectLang } from './i18n.js?v=14';

const $ = (id) => document.getElementById(id);
function takeUrlLang() {
  try {
    const u = new URL(location.href);
    const l = u.searchParams.get('lang');
    if (!u.searchParams.has('lang')) return null;
    u.searchParams.delete('lang');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    return l === 'pl' || l === 'en' ? l : null;
  } catch (e) { return null; }
}
const store = {
  get(k, def) { try { const v = localStorage.getItem('mt.' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem('mt.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } },
  clear() { try { Object.keys(localStorage).filter((k) => k.startsWith('mt.')).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* ignore */ } },
};

const DEFAULTS = {
  lang: null, theme: 'system', sound: true, freq: 650, volume: 0.6, adaptive: true, startWpm: 12, tolerance: 1.0,
  polish: null, punct: false, source: null, hints: HINTS_AFTER_ERROR, trainTree: true, charWpm: 18, timeMode: Trainer.TIME_AUTO,
};
// What the browser kept is only data: known names, the right kind of value, the right range. Anything else falls back.
const RANGES = { freq: [400, 1000], volume: [0.1, 1], startWpm: [5, 40], tolerance: [0.6, 3], charWpm: [10, 35] };
const CHOICES = {
  lang: ['pl', 'en'], theme: ['system', 'light', 'dark'], source: ['POLISH', 'ENGLISH', 'HAM', 'MIXED'], hints: [0, 1, 2], timeMode: [0, 1, 2],
};
function cleanSettings(saved) {
  const out = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    const v = saved?.[k];
    if (RANGES[k]) { if (Number.isFinite(v)) out[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], v)); }
    else if (CHOICES[k]) { if (CHOICES[k].includes(v)) out[k] = v; }
    else if (typeof v === 'boolean') out[k] = v;
  }
  return out;
}
const S = cleanSettings(store.get('settings', {}));
// Language handed over by gamestheory.org (?lang=pl|en): use it, remember it, drop it from the address bar.
const urlLang = takeUrlLang();
if (urlLang) { S.lang = urlLang; store.set('settings', S); }
if (!S.lang) S.lang = detectLang();
if (S.polish == null) S.polish = S.lang === 'pl';
if (!S.source) S.source = S.lang === 'pl' ? 'POLISH' : 'ENGLISH';
const saveSettings = () => store.set('settings', S);

// ------------------------------------------------------------------ core objects
let alphabet = new MorseAlphabet(S.polish, S.punct);
const tone = new ToneEngine();
const tree = new TreeView($('tree'));
const trainer = new Trainer(S.polish, S.punct, S.source);
trainer.setTimeMode(S.timeMode);
trainer.load(store.get('trainer', null));

let mode = 'send';
let view = 'send';
let message = store.get('msg', '');
let word = '';
let undoText = null, undoTimer = 0;

const decoder = new KeyerDecoder(alphabet, {
  onCodeChanged(code) {
    if (mode === 'train') training.onCodeChanged(code);
    tree.setActiveCode(code);
    if (mode === 'send') renderSendCode();
  },
  onCharacter(code, entry) {
    if (mode === 'train') { training.onCharacter(code, entry); return; }
    if (entry) { word += entry.symbol; tree.flash(code, 'good'); }
    else { tree.flash(code, 'bad'); toast(t('unknown_code') + ' ' + MorseAlphabet.pretty(code)); vibrate(40); }
    renderSend();
  },
  onWordBreak() {
    if (mode === 'train') return;
    commitWord();
  },
  onErrorSign() {
    if (mode === 'train') { training.onCharacter('........', null); return; }
    word = '';
    toast(t('error_word_deleted'));
    renderSend();
  },
});
function applyDecoderSettings() {
  decoder.setAdaptive(S.adaptive);
  decoder.setFixedWpm(S.startWpm);
  decoder.setTolerance(S.tolerance);
}
applyDecoderSettings();
(() => {
  const sp = store.get('speed', null);
  if (sp) { decoder.restoreSpeed(sp.dot, sp.dash); decoder.restoreGaps(sp.intra, sp.inter, sp.cut); } else decoder.setSpeedWpm(S.startWpm);
})();
function saveSpeed() {
  store.set('speed', { dot: decoder.dotMs, dash: decoder.dashMs, intra: decoder.intraGapUnits(), inter: decoder.interGapUnits(), cut: decoder.cutGapUnits() });
}

const training = new TrainingController({
  tone, decoder, trainer, tree,
  alphabet: () => alphabet,
  saveTrainer: () => { store.set('trainer', trainer.toJSON()); saveSpeed(); },
  setTaskButtons(on) { $('btn-replay').hidden = !on; $('btn-skip').hidden = !on; },
  showChoices,
  markChoices,
  feedback: (ok) => vibrate(ok ? 15 : 60),
  renderCode,
  scheduleFrame: () => loop(),
});
training.applySettings(S);

// ------------------------------------------------------------------ helpers
function vibrate(ms) { if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) try { navigator.vibrate(ms); } catch (e) { /* ignore */ } }
let toastTimer = 0;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 1800);
}
function glyphHtml(code) { return [...code].map((c) => (c === '.' ? '<i class="g-dot"></i>' : '<i class="g-dash"></i>')).join(''); }
function renderCode(el, code, symbol, cls) {
  if (!code) { el.innerHTML = ''; return; }
  let html = glyphHtml(code);
  if (symbol) html += `<span class="arrow">→</span><span class="sym ${cls || ''}">${escapeHtml(symbol)}</span>`;
  el.innerHTML = html;
}
/** Texts may carry a few marks: {dot} {dash} = drawn elements, {share} {more} = iPhone buttons, {b} = bold, {k} = a keyboard key. */
function withGlyphs(s) {
  return escapeHtml(s).replace(/\{dot\}/g, '<i class="i-dot"></i>').replace(/\{dash\}/g, '<i class="i-dash"></i>')
    .replace(/\{(share|more)\}/g, '<svg class="ic" aria-hidden="true"><use href="#i-$1"/></svg>')
    .replace(/\{(\/?)b\}/g, '<$1b>').replace(/\{(\/?)k\}/g, '<$1kbd>');
}
const setIcon = (useId, name) => $(useId).setAttribute('href', '#i-' + name);

// ------------------------------------------------------------------ send mode
function commitWord() {
  if (word) {
    message = (message ? message + ' ' : '') + word;
    word = '';
    store.set('msg', message);
  }
  renderSend();
}
function renderSendCode() {
  const code = decoder.code;
  const e = code ? alphabet.decode(code) : null;
  renderCode($('msg-code'), code, code ? (e ? e.symbol : '?') : null, e ? '' : 'bad');
  $('send-help').hidden = !!(message || word || code);
}
function renderSend() {
  const box = $('msg-text');
  box.textContent = message;
  box.scrollTop = box.scrollHeight;
  $('msg-word').textContent = word;
  $('msg-word').parentElement.classList.toggle('long', word.length > 11);
  $('msg-ph').hidden = !!(message || word);
  $('btn-first').hidden = trainer.lessonsDone > 0;
  renderSendCode();
  updateKeyHint();
  const undo = undoText != null, clr = $('btn-clear');
  clr.classList.toggle('undo', undo);
  clr.title = t(undo ? 'undo' : 'clear');
  clr.setAttribute('aria-label', clr.title);
  setIcon('clear-use', undo ? 'undo' : 'trash');
  $('clear-txt').textContent = t(undo ? 'act_undo' : 'act_clear');
}
function backspace(wholeWord) {
  decoder.reset();
  if (word) word = wholeWord ? '' : word.slice(0, -1);
  else if (message) {
    if (wholeWord) { const i = message.lastIndexOf(' '); message = i < 0 ? '' : message.slice(0, i); }
    else message = message.slice(0, -1).replace(/ $/, '');
    store.set('msg', message);
  }
  renderSend();
}
function clearOrUndo() {
  if (undoText != null) { message = undoText; undoText = null; clearTimeout(undoTimer); }
  else {
    if (!message && !word) return;
    undoText = (message + (word ? (message ? ' ' : '') + word : ''));
    message = ''; word = '';
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => { undoText = null; renderSend(); }, 8000);
  }
  decoder.reset();
  store.set('msg', message);
  renderSend();
}
async function copyMessage() {
  const text = (message + (word ? (message ? ' ' : '') + word : '')).trim();
  if (!text) { toast(t('nothing_to_copy')); return; }
  try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch (e) { toast(text); }
}

// ------------------------------------------------------------------ key input
const keyEl = $('key');
let keyIsDown = false;
function keyDown() {
  if (keyIsDown) return;
  tone.ensure();
  if (view !== 'send' && view !== 'train') return;
  if (mode === 'train' && !training.beforeKeyDown()) return;
  keyIsDown = true;
  keyEl.classList.add('down');
  keyEl.classList.remove('hint');
  tone.keyOn();
  decoder.keyDown(performance.now());
  tree.setKeyDown(true);
  loop();
}
// Pulse the key while nothing is written yet (send) or on the lesson start screen, so it is clear what to press.
function updateKeyHint() {
  const idle = !keyIsDown && !decoder.busy() && !decoder.code;
  const empty = view === 'send' ? !message && !word : view === 'train' && !$('train-hub').hidden;
  keyEl.classList.toggle('hint', idle && empty);
}
function keyUp() {
  if (!keyIsDown) return;
  keyIsDown = false;
  keyEl.classList.remove('down');
  tone.keyOff();
  decoder.keyUp(performance.now());
  tree.setKeyDown(false);
  loop();
}
keyEl.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  keyEl.setPointerCapture(e.pointerId);
  keyDown();
});
keyEl.addEventListener('pointerup', (e) => { e.preventDefault(); keyUp(); });
keyEl.addEventListener('pointercancel', keyUp);
keyEl.addEventListener('lostpointercapture', keyUp);
keyEl.addEventListener('contextmenu', (e) => e.preventDefault());
keyEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

function typingTarget(e) {
  const el = e.target;
  return el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
window.addEventListener('keydown', (e) => {
  if (e.code !== 'Space' || typingTarget(e) || (view !== 'send' && view !== 'train')) return;
  e.preventDefault();
  if (!e.repeat) keyDown();
});
window.addEventListener('keyup', (e) => {
  if (e.code !== 'Space' || typingTarget(e)) return;
  e.preventDefault();
  keyUp();
});
window.addEventListener('blur', keyUp);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { keyUp(); tone.sleep(); } else tone.wake().then(() => { if (!document.hidden && view === 'train') training.resume(); });
});

// back button: click = character, long press = word
let backTimer = 0, backLong = false;
$('btn-back').addEventListener('pointerdown', () => { backLong = false; backTimer = setTimeout(() => { backLong = true; backspace(true); }, 550); });
$('btn-back').addEventListener('pointerup', () => { clearTimeout(backTimer); if (!backLong) backspace(false); });
$('btn-back').addEventListener('pointerleave', () => clearTimeout(backTimer));
$('btn-back').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); backspace(false); } });
$('btn-clear').addEventListener('click', clearOrUndo);
$('btn-copy').addEventListener('click', copyMessage);
$('btn-replay').addEventListener('click', () => { tone.ensure(); training.replay(); });
$('btn-skip').addEventListener('click', () => training.skip());
$('btn-first').addEventListener('click', () => setView('train'));
$('st-go').addEventListener('click', () => setView('train'));

// ------------------------------------------------------------------ choices (what do you hear?)
function showChoices(on, options, words, onPick) {
  const box = $('choices');
  box.hidden = !on;
  keyEl.hidden = on;                 // the answers take the place of the key
  updateTip();
  if (!on) return;
  box.innerHTML = '';
  options.forEach((opt, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'choice' + (words ? ' word' : '');
    b.dataset.n = i + 1;
    b.textContent = opt;
    b.addEventListener('click', () => onPick(i));
    box.appendChild(b);
  });
}
function markChoices(good, bad) {
  const btns = $('choices').querySelectorAll('.choice');
  btns.forEach((b, i) => { b.disabled = true; if (i === good) b.classList.add('good'); if (i === bad) b.classList.add('bad'); });
}

window.addEventListener('keydown', (e) => {
  if (!/^[1-4]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey || typingTarget(e) || $('choices').hidden || view !== 'train') return;
  $('choices').querySelectorAll('.choice')[Number(e.key) - 1]?.click();
});
/** One line under the key: what to do right now. */
function updateTip() {
  const start = mode === 'train' && $('train-task').hidden;
  $('key-tip').innerHTML = `<span>${withGlyphs(t(!$('choices').hidden ? 'tip_choose' : start ? 'tip_start' : 'tip_space'))}</span>`;
}

// ------------------------------------------------------------------ frame loop: key ring, decoder timing, training
const ring = $('key-ring'), capT = $('key-cap');
let rafId = 0;
function loop() { if (!rafId) rafId = requestAnimationFrame(frame); }
function frame(now) {
  rafId = 0;
  decoder.tick(now);
  let need = decoder.busy();
  if (mode === 'train' && training.tick(now)) need = true;
  // ring
  let frac = 0, color = 'var(--text2)';
  let dash = false;
  if (decoder.down) {
    const held = now - decoder.downAt;
    const th = decoder.dashThresholdMs();
    frac = Math.min(1, held / th);
    dash = held >= th;
    color = dash ? 'var(--dash)' : 'var(--text2)';
  } else {
    const cp = decoder.charGapProgress(now);
    const wp = decoder.wordGapProgress(now);
    if (cp >= 0) { frac = cp; color = 'var(--text2)'; } else if (wp >= 0) { frac = wp; color = 'var(--blue)'; }
  }
  ring.style.strokeDasharray = `${(frac * 100).toFixed(2)} 100`;
  ring.style.stroke = color;
  keyEl.classList.toggle('dash', dash);
  updateKeyHint();
  if (need) loop();
  else { saveSpeed(); updateCaption(); }
}
function updateCaption() {
  const w = Math.round(S.adaptive ? decoder.effectiveWpm() : S.startWpm);
  const s = S.adaptive ? t('speed_adaptive', w) : t('speed_fixed', w);
  capT.textContent = mode === 'train' ? t('speed_you', s) : s;
}

// ------------------------------------------------------------------ views / tabs
const views = { send: 'view-work', train: 'view-work', stats: 'view-stats', ref: 'view-ref', settings: 'view-settings' };
function setView(v, push = true) {
  if (!views[v]) v = 'send';
  keyUp();
  tone.stopPlayback();
  if (view === 'train' && v !== 'train') training.exit();
  view = v;
  document.body.dataset.view = v;
  document.querySelectorAll('.tab').forEach((b) => { if (b.dataset.view === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  for (const id of new Set(Object.values(views))) $(id).hidden = id !== views[v];
  if (v === 'send' || v === 'train') {
    mode = v;
    $('view-work').dataset.mode = v;
    $('panel-send').hidden = v !== 'send';
    $('panel-train').hidden = v !== 'train';
    $('btn-back').hidden = v !== 'send';
    $('btn-clear').hidden = v !== 'send';
    $('btn-copy').hidden = v !== 'send';
    decoder.reset();
    tree.setProgress(null, null);
    tree.setHintCode(null);
    tree.setDemoCode(null);
    tree.setAlpha(1);
    if (v === 'train') training.enter();
    else { $('btn-replay').hidden = true; $('btn-skip').hidden = true; showChoices(false); renderSend(); }
    updateCaption();
    updateTip();
  } else if (v === 'stats') renderStats();
  else if (v === 'ref') renderRef();
  else if (v === 'settings') renderSettings();
  if (push) { history.replaceState(null, '', v === 'send' ? location.pathname : '#' + v); window.scrollTo(0, 0); }
  updatePhoneTip();
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h === 'android' || h === 'iphone') { showApp(h); return; } setView(h || 'send', false); });

// ------------------------------------------------------------------ statistics
function renderStats() {
  const tr = trainer;
  $('st-lessons').textContent = tr.lessonsDone;
  const today = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  $('st-streak').textContent = tr.currentDayStreak(today);
  $('st-sprint').textContent = tr.bestSprint;
  const min = Math.round(tr.totalMs / 60000);
  $('st-time').textContent = min >= 60 ? t('stat_time_value', Math.floor(min / 60), min % 60) : t('stat_time_min', min);
  renderChart();
  const weak = tr.weakest(5), info = tr.charInfo();
  $('st-weak').innerHTML = weak.map((c) => `<button class="weak__c serif" type="button" data-sym="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('');
  $('st-weak-note').textContent = weak.length ? '' : t(info.some((c) => c.attempts >= 3) ? 'stat_all_good' : 'stat_weak_none');
  const locked = info.filter((c) => !c.unlocked);
  $('st-off').hidden = !locked.length;
  $('st-locked').innerHTML = locked.map((c) => `<button class="pc off" type="button" data-sym="${escapeHtml(c.symbol)}">${escapeHtml(c.symbol)}</button>`).join('');
  $('st-grid').innerHTML = info.filter((c) => c.unlocked).map((c) => {
    const known = c.recent >= 0, pct = known ? Math.round(c.recent * 100) : 0;
    const cls = !known ? '' : c.recent >= 0.9 ? 'great' : c.recent < 0.7 ? 'weak' : 'mid';
    return `<button class="cc ${cls}" type="button" data-sym="${escapeHtml(c.symbol)}"><b>${escapeHtml(c.symbol)}</b>`
      + `<svg class="cc__bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true"><rect width="100" height="4"/><rect class="v" width="${pct}" height="4"/></svg>`
      + `<span>${known ? pct + '%' : t('stat_new')}</span><span>${known && c.wpm > 0 ? Math.round(c.wpm) + ' WPM' : ''}</span></button>`;
  }).join('');
}
function renderChart() {
  const h = trainer.history, svg = $('st-chart'), on = h.length >= 2;
  $('st-chart-empty').hidden = on;
  $('st-go').hidden = trainer.lessonsDone > 0;
  svg.toggleAttribute('hidden', !on);
  if (!on) return;
  const vals = h.map((x) => x.wpm), last = vals.length - 1;
  let lo = Math.floor(Math.min(...vals) / 5) * 5, hi = Math.ceil(Math.max(...vals) / 5) * 5;
  if (hi - lo < 10) hi = lo + 10;
  const W = Math.max(260, svg.clientWidth || 600), H = 210, L = 30, R = 34, T = 12, B = 12;
  const x = (i) => L + (i * (W - L - R)) / last, y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  let grid = '';
  for (let v = lo; v <= hi; v += 5) grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('aria-label', t('chart_label', vals.length, Math.round(vals[0]), Math.round(vals[last])));
  svg.innerHTML = `${grid}<polygon points="${L},${H - B} ${pts} ${W - R},${H - B}"/><polyline points="${pts}"/>`
    + `<circle cx="${x(last)}" cy="${y(vals[last])}" r="4.5"/><text class="now" x="${x(last) + 10}" y="${y(vals[last]) + 5}">${Math.round(vals[last])}</text>`;
}
let playedBtn = null, playedTimer = 0;
/** Plays one character; the tile that was tapped stays lit while it sounds. */
function playSymbol(sym, btn) {
  const code = MorseAlphabet.codeOfAny(sym);
  if (!code) return;
  const seq = Timing.codeSequence(code, Math.max(12, S.charWpm));
  const lead = tone.play(seq);
  clearTimeout(playedTimer);
  playedBtn?.classList.remove('playing');
  playedBtn = btn || null;
  if (!btn) return;
  btn.classList.add('playing');
  playedTimer = setTimeout(() => btn.classList.remove('playing'), lead + Timing.totalMs(seq) + 120);
}
for (const id of ['st-grid', 'st-locked', 'st-weak', 'ref-groups', 'hub-chars']) {
  $(id).addEventListener('click', (e) => { const b = e.target.closest('[data-sym]'); if (b) { tone.ensure(); playSymbol(b.dataset.sym, b); } });
}

// ------------------------------------------------------------------ alphabet page
function renderRef() {
  document.querySelectorAll('#ref-groups .ref').forEach((b) => {
    const e = MorseAlphabet.all().find((x) => x.symbol === b.dataset.sym);
    b.classList.toggle('off', !!e && ((e.category === 'POLISH' && !S.polish) || (e.category === 'PUNCTUATION' && !S.punct)));
    const code = b.querySelector('span');
    if (e && !code.dataset.drawn) {   // the static table has the code as text; draw it as real dots and dashes
      code.dataset.drawn = '1';
      b.setAttribute('aria-label', e.symbol + ' ' + code.textContent);
      code.innerHTML = glyphHtml(e.code);
    }
  });
}

// ------------------------------------------------------------------ settings
function renderSettings() {
  const f = $('settings-form');
  const chips = (key, opts) => `<div class="chips" role="group" aria-label="${escapeHtml(t(key === 'timeMode' ? 'time_limit' : key === 'lang' ? 'language' : key))}" data-key="${key}">${opts.map(([v, label]) => `<button class="chip" type="button" data-v="${v}" aria-pressed="${String(S[key]) === String(v)}">${label}</button>`).join('')}</div>`;
  const sw = (key, label) => `<button class="switch" type="button" role="switch" data-key="${key}" aria-checked="${!!S[key]}" aria-label="${escapeHtml(label)}"></button>`;
  const range = (key, label, min, max, step, fmt) => `<span class="row-inline"><input type="range" data-key="${key}" aria-label="${escapeHtml(label)}" min="${min}" max="${max}" step="${step}" value="${S[key]}"><output data-for="${key}">${fmt(S[key])}</output></span>`;
  const set = (title, desc, ctl) => `<div class="set"><div class="set__txt"><b>${title}</b>${desc ? `<small>${desc}</small>` : ''}</div>${ctl}</div>`;
  const swRow = (title, desc, key) => set(title, desc, sw(key, title));
  const rangeRow = (title, desc, key, ...a) => set(title, desc, range(key, title, ...a));
  const card = (title, ...rows) => `<section class="card box"><h2>${title}</h2>${rows.join('')}</section>`;
  const pct = (v) => Math.round(v * 100) + '%';
  const wpm = (v) => v + ' WPM';
  const hz = (v) => v + ' Hz';
  f.innerHTML = '<div class="setcol">'
    + (canSave ? card(t('sec_iphone'), `<p class="muted">${escapeHtml(t('sec_iphone_text'))}</p>`, `<button class="btn" type="button" id="btn-save">${t('phonetip_how')}</button>`) : '')
    + card(t('sec_look'),
      set(t('theme'), '', chips('theme', [['system', t('theme_system')], ['light', t('theme_light')], ['dark', t('theme_dark')]])),
      set(t('language'), '', chips('lang', [['en', 'English'], ['pl', 'Polski']])))
    + card(t('sec_sound'),
      swRow(t('sound_on'), '', 'sound'),
      rangeRow(t('tone_pitch'), '', 'freq', 400, 1000, 10, hz),
      rangeRow(t('volume'), '', 'volume', 0.1, 1, 0.05, pct))
    + card(t('sec_speed'),
      swRow(t('adaptive'), t('adaptive_desc'), 'adaptive'),
      rangeRow(t('start_wpm'), t('start_wpm_desc'), 'startWpm', 5, 40, 1, wpm),
      rangeRow(t('tolerance'), t('tolerance_desc'), 'tolerance', 0.6, 3, 0.1, pct),
      set(t('forget_speed'), t('forget_speed_desc'), `<button class="btn" type="button" id="btn-forget">${t('forget_speed')}</button>`))
    + '</div><div class="setcol">'
    + card(t('sec_training'),
      set(t('source'), '', chips('source', [['POLISH', t('source_pl')], ['ENGLISH', t('source_en')], ['HAM', t('source_ham')], ['MIXED', t('source_mixed')]])),
      set(t('hints'), t('hints_desc'), chips('hints', [[0, t('hints_always')], [1, t('hints_error')], [2, t('hints_never')]])),
      swRow(t('train_tree'), t('train_tree_desc'), 'trainTree'),
      rangeRow(t('char_wpm'), t('char_wpm_desc'), 'charWpm', 10, 35, 1, wpm),
      set(t('time_limit'), t('time_limit_desc'), chips('timeMode', [[0, t('time_auto')], [1, t('time_always')], [2, t('time_off')]])),
      set(t('level'), t('level_desc'), `<span class="row-inline"><input type="range" id="level" aria-label="${escapeHtml(t('level'))}" min="2" max="${trainer.total()}" step="1" value="${trainer.unlocked}"><output id="level-out">${trainer.unlocked} / ${trainer.total()}</output></span>`),
      set(t('reset'), t('reset_desc'), `<button class="btn btn--danger" type="button" id="btn-reset">${t('reset')}</button>`))
    + card(t('sec_chars'),
      swRow(t('polish'), t('polish_desc'), 'polish'),
      swRow(t('punct'), t('punct_desc'), 'punct'))
    + card(t('sec_about'),
      `<p class="muted">${escapeHtml(t('about_text'))}</p><p class="muted small">${escapeHtml(t('licenses'))}</p>`,
      `<button class="btn" type="button" id="btn-clear-data">${t('clear_data')}</button>`)
    + '</div>';

  $('btn-save')?.addEventListener('click', () => showApp('iphone'));
  f.querySelectorAll('.chips').forEach((box) => box.addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    const key = box.dataset.key;
    const raw = b.dataset.v;
    S[key] = /^\d+$/.test(raw) ? Number(raw) : raw;
    box.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
    onSettingChanged(key);
    if (key === 'source') syncLevel();
  }));
  f.querySelectorAll('.switch').forEach((b) => b.addEventListener('click', () => {
    const key = b.dataset.key;
    S[key] = !S[key];
    b.setAttribute('aria-checked', String(S[key]));
    onSettingChanged(key);
    if (key === 'polish' || key === 'punct') syncLevel();
  }));
  f.querySelectorAll('input[type=range][data-key]').forEach((inp) => {
    const out = f.querySelector(`output[data-for="${inp.dataset.key}"]`);
    const fmt = { freq: hz, volume: pct, startWpm: wpm, tolerance: pct, charWpm: wpm }[inp.dataset.key];
    inp.addEventListener('input', () => { S[inp.dataset.key] = Number(inp.value); out.textContent = fmt(Number(inp.value)); onSettingChanged(inp.dataset.key); });
    if (inp.dataset.key === 'freq' || inp.dataset.key === 'volume') inp.addEventListener('change', () => playSymbol('E'));
  });
  function syncLevel() {               // the number of characters depends on the sets switched on
    const l = $('level');
    l.max = trainer.total(); l.value = trainer.unlocked;
    $('level-out').textContent = `${trainer.unlocked} / ${trainer.total()}`;
  }
  $('level').addEventListener('input', (e) => {
    trainer.setUnlocked(Number(e.target.value));
    $('level-out').textContent = `${trainer.unlocked} / ${trainer.total()}`;
    store.set('trainer', trainer.toJSON());
    training.restartWithNewItem();
  });
  $('btn-forget').addEventListener('click', () => { decoder.setSpeedWpm(S.startWpm); saveSpeed(); toast(t('forget_speed_done')); });
  $('btn-reset').addEventListener('click', () => {
    if (!confirm(t('reset_confirm'))) return;
    trainer.resetProgress();
    store.set('trainer', trainer.toJSON());
    training.restartWithNewItem();
    toast(t('reset_done'));
    renderSettings();
  });
  $('btn-clear-data').addEventListener('click', () => { store.clear(); toast(t('clear_data_done')); });
}

function onSettingChanged(key) {
  switch (key) {
    case 'theme': applyTheme(); break;
    case 'lang': applyLang(); break;
    case 'sound': case 'freq': case 'volume': applyTone(); break;
    case 'adaptive': case 'startWpm': case 'tolerance': applyDecoderSettings(); updateCaption(); break;
    case 'polish': case 'punct': case 'source':
      alphabet = new MorseAlphabet(S.polish, S.punct);
      decoder.setAlphabet(alphabet);
      tree.setEntries(alphabet.treeEntries());
      trainer.configure(S.polish, S.punct, S.source);
      store.set('trainer', trainer.toJSON());
      training.restartWithNewItem();
      break;
    case 'timeMode': trainer.setTimeMode(S.timeMode); break;
    default: break;
  }
  training.applySettings(S);
  saveSettings();
}

// ------------------------------------------------------------------ theme, language, tone
const media = window.matchMedia('(prefers-color-scheme: dark)');
const isDark = () => S.theme === 'dark' || (S.theme === 'system' && media.matches);
function applyTheme() {
  const dark = isDark(), root = document.documentElement;
  root.classList.add('no-anim');          // every colour changes at once, nothing fades piece by piece
  root.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').setAttribute('content', dark ? '#15130f' : '#f3eee4');
  setIcon('theme-use', dark ? 'sun' : 'moon');
  const b = $('btn-theme');
  b.title = t(dark ? 'theme_to_light' : 'theme_to_dark');
  b.setAttribute('aria-label', b.title);
  tree.readColors();
  setTimeout(() => root.classList.remove('no-anim'), 60);
}
media.addEventListener?.('change', () => { if (S.theme === 'system') applyTheme(); });
$('btn-theme').addEventListener('click', () => {
  S.theme = isDark() ? 'light' : 'dark';
  onSettingChanged('theme');
  if (view === 'settings') renderSettings();
});
function applyTone() {
  tone.setEnabled(S.sound); tone.freq = S.freq; tone.volume = S.volume;
  setIcon('sound-use', S.sound ? 'sound' : 'mute');
  const b = $('btn-sound');
  b.classList.toggle('off', !S.sound);
  b.title = t(S.sound ? 'sound_mute' : 'sound_unmute');
  b.setAttribute('aria-label', b.title);
}
$('btn-sound').addEventListener('click', () => { S.sound = !S.sound; onSettingChanged('sound'); });
function applyLang() {
  setLang(S.lang);
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = withGlyphs(t(el.dataset.i18nHtml)); });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); el.setAttribute('aria-label', el.title); });
  document.querySelectorAll('[data-i18n-aria]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nAria)));
  $('btn-lang').textContent = getLang() === 'pl' ? 'EN' : 'PL';
  $('btn-lang').title = t('lang_switch');
  // Links back to the hub carry the language, so gamestheory.org opens in the same one.
  document.querySelectorAll('a[href^="https://gamestheory.org/"]').forEach((a) => { a.href = 'https://gamestheory.org/?lang=' + getLang(); });
  document.title = t('doc_title');
  applyTheme();
  applyTone();
  if (mode === 'train' && view === 'train') training.render();
  if (view === 'stats') renderStats();
  if (view === 'settings') renderSettings();
  renderSend();
  updateCaption();
  updateTip();
}
$('btn-lang').addEventListener('click', () => {
  S.lang = getLang() === 'pl' ? 'en' : 'pl';
  onSettingChanged('lang');
});

// ------------------------------------------------------------------ privacy notice
function showNotice(force) {
  if (!force && store.get('notice', false)) return;
  $('notice').hidden = false;
  updatePhoneTip();
}
$('notice-ok').addEventListener('click', () => { $('notice').hidden = true; store.set('notice', true); setTimeout(updatePhoneTip, 500); });   // a double tap must not close the next one too
$('btn-privacy').addEventListener('click', () => showNotice(true));

// ------------------------------------------------------------------ on a phone: the Android app, or an icon on the iPhone Home Screen
const APPS = ['android', 'iphone'];
/** Opens one of the two dialogs and closes the other one; null closes both. */
function showApp(which) { if (which === 'iphone') closePhoneTip(); for (const id of APPS) { const d = $(id); if (id === which) { if (!d.open) d.showModal(); d.scrollTop = 0; } else if (d.open) d.close(); } }
for (const id of APPS) {
  $('btn-' + id).addEventListener('click', () => showApp(id));
  $('to-' + id).addEventListener('click', () => showApp(id));
  $(id + '-close').addEventListener('click', () => showApp(null));
  $(id).addEventListener('click', (e) => { if (e.target.id === id) showApp(null); });
}
// An iPad introduces itself as a Mac, only with a touch screen. Opened from its own icon, the page needs no such button.
const onApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const fromIcon = navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
$('btn-android').hidden = onApple;
const canSave = onApple && !fromIcon;
$('btn-iphone').hidden = !canSave;
// Told once on an iPhone or iPad that the page can be saved like an app; later it is in Settings. Never together with the privacy notice or over a task.
let tipSeen = store.get('phonetip', false);
function updatePhoneTip() { $('phonetip').hidden = !canSave || tipSeen || !$('notice').hidden || (view === 'train' && !$('train-task').hidden); }
function closePhoneTip() { if (!canSave || tipSeen) return; tipSeen = true; store.set('phonetip', true); updatePhoneTip(); }
$('phonetip-ok').addEventListener('click', closePhoneTip);
$('phonetip-how').addEventListener('click', () => showApp('iphone'));
const startHash = location.hash.slice(1);
if (APPS.includes(startHash)) { showApp(startHash); history.replaceState(null, '', location.pathname); }

// ------------------------------------------------------------------ start
applyLang();                               // also the theme and the sound
tree.setEntries(alphabet.treeEntries());
document.fonts?.ready.then(() => tree.draw());
setView(location.hash.slice(1) || 'send', false);
new MutationObserver(() => { updateKeyHint(); updateTip(); updatePhoneTip(); }).observe($('train-task'), { attributes: true, attributeFilter: ['hidden'] });
let chartTimer = 0;
window.addEventListener('resize', () => { clearTimeout(chartTimer); chartTimer = setTimeout(() => { if (view === 'stats') renderChart(); }, 120); });
updateKeyHint();
showNotice(false);
updatePhoneTip();
// A copy of the page for opening without the internet. Not on "localhost": while working on the code every reload has to show the edited file.
if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => { /* private mode: works online only */ }));
}
