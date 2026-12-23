// Morse Trainer — web app entry: key input (pointer / touch / Space), send mode, tabs, settings, stats, persistence.
import { MorseAlphabet, KeyerDecoder, Trainer, Timing } from './core.js';
import { ToneEngine } from './audio.js';
import { TreeView } from './treeview.js';
import { TrainingController, escapeHtml, HINTS_AFTER_ERROR } from './training.js';
import { t, setLang, getLang, detectLang, plural } from './i18n.js';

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
const S = Object.assign({}, DEFAULTS, store.get('settings', {}));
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
function withGlyphs(s) {
  return escapeHtml(s).replace(/\{dot\}/g, '<i class="i-dot"></i>').replace(/\{dash\}/g, '<i class="i-dash"></i>');
}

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
}
function renderSend() {
  $('msg-text').textContent = message;
  $('msg-word').textContent = word;
  $('send-help').hidden = !!(message || word);
  renderSendCode();
  updateKeyHint();
  const clr = $('btn-clear');
  clr.classList.toggle('undo', undoText != null);
  clr.title = t(undoText != null ? 'undo' : 'clear');
  clr.setAttribute('aria-label', clr.title);
  clr.innerHTML = undoText != null
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/></svg>';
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
document.addEventListener('visibilitychange', () => { if (document.hidden) { keyUp(); tone.stopPlayback(); } });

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

// ------------------------------------------------------------------ choices (what do you hear?)
function showChoices(on, options, words, onPick) {
  const box = $('choices');
  box.hidden = !on;
  $('key').style.visibility = on ? 'hidden' : '';
  if (!on) return;
  box.innerHTML = '';
  options.forEach((opt, i) => {
    const b = document.createElement('button');
    b.className = 'choice' + (words ? ' word' : '');
    b.textContent = opt;
    b.addEventListener('click', () => onPick(i));
    box.appendChild(b);
  });
}
function markChoices(good, bad) {
  const btns = $('choices').querySelectorAll('.choice');
  btns.forEach((b, i) => { b.disabled = true; if (i === good) b.classList.add('good'); if (i === bad) b.classList.add('bad'); });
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
  document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  for (const id of new Set(Object.values(views))) $(id).hidden = id !== views[v];
  if (v === 'send' || v === 'train') {
    mode = v;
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
  } else if (v === 'stats') renderStats();
  else if (v === 'ref') renderRef();
  else if (v === 'settings') renderSettings();
  if (push) history.replaceState(null, '', v === 'send' ? location.pathname : '#' + v);
}
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h === 'android') { showAndroid(true); return; } setView(h || 'send', false); });

// ------------------------------------------------------------------ statistics
function renderStats() {
  const tr = trainer;
  $('st-lessons').textContent = tr.lessonsDone;
  const today = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  $('st-streak').textContent = tr.currentDayStreak(today);
  $('st-sprint').textContent = tr.bestSprint;
  const min = Math.round(tr.totalMs / 60000);
  $('st-time').textContent = min >= 60 ? t('stat_time_value', Math.floor(min / 60), min % 60) : t('stat_time_min', min);
  // chart
  const h = tr.history, svg = $('st-chart');
  $('st-chart-empty').hidden = h.length >= 2;
  svg.style.display = h.length >= 2 ? '' : 'none';
  if (h.length >= 2) {
    const vals = h.map((x) => x.wpm);
    let lo = Math.floor(Math.min(...vals) / 5) * 5, hi = Math.ceil(Math.max(...vals) / 5) * 5;
    if (hi - lo < 10) hi = lo + 10;
    const W = 600, H = 220, L = 34, R = 10, T = 10, B = 20;
    const x = (i) => L + (i * (W - L - R)) / (h.length - 1);
    const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    let grid = '';
    for (let v = lo; v <= hi; v += 5) grid += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="4" y="${y(v) + 4}">${v}</text>`;
    const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    svg.innerHTML = `${grid}<polygon points="${L},${H - B} ${pts} ${W - R},${H - B}" fill="var(--dash)" opacity=".12"/>`
      + `<polyline points="${pts}" fill="none" stroke="var(--dash)" stroke-width="3" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>`
      + `<circle cx="${x(vals.length - 1)}" cy="${y(vals[vals.length - 1])}" r="5" fill="var(--dash)"/>`;
  }
  const weak = tr.weakest(5);
  const wEl = $('st-weak');
  wEl.textContent = weak.length ? t('stat_weakest', weak.join(' ')) : t('stat_all_good');
  wEl.style.color = weak.length ? 'var(--warn)' : 'var(--good)';
  $('st-grid').innerHTML = tr.charInfo().map((c) => {
    const cls = !c.unlocked ? 'locked' : c.recent < 0 ? '' : c.recent >= 0.9 ? 'great' : c.recent < 0.7 ? 'weak' : '';
    const acc = c.recent < 0 ? '—' : Math.round(c.recent * 100) + '%';
    const w = c.wpm > 0 ? Math.round(c.wpm) + ' WPM' : '';
    return `<button class="cc ${cls}" data-sym="${escapeHtml(c.symbol)}"><b>${escapeHtml(c.symbol)}</b><span>${acc}</span><span>${w}</span></button>`;
  }).join('');
}
function playSymbol(sym) {
  const code = MorseAlphabet.codeOfAny(sym);
  if (!code) return;
  tone.play(Timing.codeSequence(code, Math.max(12, S.charWpm)));
}
$('st-grid').addEventListener('click', (e) => { const b = e.target.closest('[data-sym]'); if (b) playSymbol(b.dataset.sym); });

// ------------------------------------------------------------------ alphabet page
function renderRef() {
  document.querySelectorAll('#ref-groups .ref').forEach((b) => {
    const e = MorseAlphabet.all().find((x) => x.symbol === b.dataset.sym);
    b.classList.toggle('off', !!e && ((e.category === 'POLISH' && !S.polish) || (e.category === 'PUNCTUATION' && !S.punct)));
  });
}
$('ref-groups').addEventListener('click', (e) => { const b = e.target.closest('[data-sym]'); if (b) playSymbol(b.dataset.sym); });

// ------------------------------------------------------------------ settings
function renderSettings() {
  const f = $('settings-form');
  const chips = (key, opts, onChange) => `<div class="chips" data-key="${key}">${opts.map(([v, label]) => `<button class="chip" data-v="${v}" aria-pressed="${String(S[key]) === String(v)}">${label}</button>`).join('')}</div>`;
  const sw = (key) => `<button class="switch" role="switch" data-key="${key}" aria-checked="${!!S[key]}" aria-label="${key}"></button>`;
  const range = (key, min, max, step, fmt) => `<span class="row-inline"><input type="range" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${S[key]}"><output data-for="${key}">${fmt(S[key])}</output></span>`;
  const set = (title, desc, ctl) => `<div class="set"><div class="set__txt"><b>${title}</b>${desc ? `<small>${desc}</small>` : ''}</div>${ctl}</div>`;
  const pct = (v) => Math.round(v * 100) + '%';
  const wpm = (v) => v + ' WPM';
  const hz = (v) => v + ' Hz';
  f.innerHTML =
    `<h2 class="eyebrow eyebrow--red">${t('sec_look')}</h2>`
    + set(t('theme'), '', chips('theme', [['system', t('theme_system')], ['light', t('theme_light')], ['dark', t('theme_dark')]]))
    + set(t('language'), '', chips('lang', [['en', 'English'], ['pl', 'Polski']]))
    + `<h2 class="eyebrow eyebrow--red">${t('sec_sound')}</h2>`
    + set(t('sound_on'), '', sw('sound'))
    + set(t('tone_pitch'), '', range('freq', 400, 1000, 10, hz))
    + set(t('volume'), '', range('volume', 0.1, 1, 0.05, pct))
    + `<h2 class="eyebrow eyebrow--red">${t('sec_speed')}</h2>`
    + set(t('adaptive'), t('adaptive_desc'), sw('adaptive'))
    + set(t('start_wpm'), t('start_wpm_desc'), range('startWpm', 5, 40, 1, wpm))
    + set(t('tolerance'), t('tolerance_desc'), range('tolerance', 0.6, 3, 0.1, pct))
    + set(t('forget_speed'), t('forget_speed_desc'), `<button class="btn" id="btn-forget">${t('forget_speed')}</button>`)
    + `<h2 class="eyebrow eyebrow--red">${t('sec_chars')}</h2>`
    + set(t('polish'), t('polish_desc'), sw('polish'))
    + set(t('punct'), t('punct_desc'), sw('punct'))
    + `<h2 class="eyebrow eyebrow--red">${t('sec_training')}</h2>`
    + set(t('source'), '', chips('source', [['POLISH', t('source_pl')], ['ENGLISH', t('source_en')], ['HAM', t('source_ham')], ['MIXED', t('source_mixed')]]))
    + set(t('hints'), t('hints_desc'), chips('hints', [[0, t('hints_always')], [1, t('hints_error')], [2, t('hints_never')]]))
    + set(t('train_tree'), t('train_tree_desc'), sw('trainTree'))
    + set(t('char_wpm'), t('char_wpm_desc'), range('charWpm', 10, 35, 1, wpm))
    + set(t('time_limit'), t('time_limit_desc'), chips('timeMode', [[0, t('time_auto')], [1, t('time_always')], [2, t('time_off')]]))
    + set(t('level'), t('level_desc'), `<span class="row-inline"><input type="range" id="level" min="2" max="${trainer.total()}" step="1" value="${trainer.unlocked}"><output id="level-out">${trainer.unlocked} / ${trainer.total()}</output></span>`)
    + set(t('reset'), t('reset_desc'), `<button class="btn btn--danger" id="btn-reset">${t('reset')}</button>`)
    + `<h2 class="eyebrow eyebrow--red">${t('sec_about')}</h2>`
    + `<p class="muted">${escapeHtml(t('about_text'))}</p><p class="muted small">${escapeHtml(t('licenses'))}</p>`
    + `<p><button class="btn" id="btn-clear-data">${t('clear_data')}</button></p>`;

  f.querySelectorAll('.chips').forEach((box) => box.addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    const key = box.dataset.key;
    const raw = b.dataset.v;
    S[key] = /^\d+$/.test(raw) ? Number(raw) : raw;
    onSettingChanged(key);
    renderSettings();
  }));
  f.querySelectorAll('.switch').forEach((b) => b.addEventListener('click', () => {
    const key = b.dataset.key;
    S[key] = !S[key];
    b.setAttribute('aria-checked', String(S[key]));
    onSettingChanged(key);
  }));
  f.querySelectorAll('input[type=range][data-key]').forEach((inp) => {
    const out = f.querySelector(`output[data-for="${inp.dataset.key}"]`);
    const fmt = { freq: hz, volume: pct, startWpm: wpm, tolerance: pct, charWpm: wpm }[inp.dataset.key];
    inp.addEventListener('input', () => { S[inp.dataset.key] = Number(inp.value); out.textContent = fmt(Number(inp.value)); onSettingChanged(inp.dataset.key); });
    if (inp.dataset.key === 'freq' || inp.dataset.key === 'volume') inp.addEventListener('change', () => playSymbol('E'));
  });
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
function applyTheme() {
  const dark = S.theme === 'dark' || (S.theme === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]').setAttribute('content', dark ? '#15130f' : '#f3eee4');
  tree.readColors();
}
media.addEventListener?.('change', () => { if (S.theme === 'system') applyTheme(); });
function applyTone() { tone.enabled = S.sound; tone.freq = S.freq; tone.volume = S.volume; }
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
  document.title = getLang() === 'pl' ? 'Morse Trener — nauka alfabetu Morse\'a jednym przyciskiem | Games Theory' : 'Morse Trainer — learn Morse code with one button | Games Theory';
  if (mode === 'train' && view === 'train') training.render();
  if (view === 'stats') renderStats();
  if (view === 'settings') renderSettings();
  renderSend();
  updateCaption();
}
$('btn-lang').addEventListener('click', () => {
  S.lang = getLang() === 'pl' ? 'en' : 'pl';
  onSettingChanged('lang');
});

// ------------------------------------------------------------------ privacy notice
function showNotice(force) {
  if (!force && store.get('notice', false)) return;
  $('notice').hidden = false;
}
$('notice-ok').addEventListener('click', () => { $('notice').hidden = true; store.set('notice', true); });
$('btn-privacy').addEventListener('click', () => showNotice(true));

// ------------------------------------------------------------------ android app dialog
function showAndroid(on) { $('android').hidden = !on; if (on) $('android-close').focus(); }
$('btn-android').addEventListener('click', () => showAndroid(true));
$('android-close').addEventListener('click', () => showAndroid(false));
$('android').addEventListener('click', (e) => { if (e.target.id === 'android') showAndroid(false); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('android').hidden) showAndroid(false); });
if (location.hash === '#android') { showAndroid(true); history.replaceState(null, '', location.pathname); }

// ------------------------------------------------------------------ start
applyTheme();
applyTone();
applyLang();
tree.setEntries(alphabet.treeEntries());
document.fonts?.ready.then(() => tree.draw());
setView(location.hash === '#android' ? 'send' : location.hash.slice(1) || 'send', false);
new MutationObserver(updateKeyHint).observe($('train-hub'), { attributes: true, attributeFilter: ['hidden'] });
updateKeyHint();
showNotice(false);
