/*!
Required Notice: Copyright 2026 Kacper (KWH), https://morse.gamestheory.org/
License: PolyForm Noncommercial 1.0.0, https://github.com/caspar-11-code/morse-trainer/blob/main/LICENSE
*/
// Training mode (port of the Android TrainingController): hub → lesson of 10 varied tasks → summary, plus a 60 s sprint.
import { MorseAlphabet, Timing, Trainer, Kind, sends, listens } from './core.js?v=14';
import { t, plural } from './i18n.js?v=14';

const SPRINT_MS = 60000;
export const HINTS_ALWAYS = 0, HINTS_AFTER_ERROR = 1, HINTS_NEVER = 2;
const $ = (id) => document.getElementById(id);
const today = () => Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);

export class TrainingController {
  /** host: { tone, decoder, alphabet(), trainer, tree, saveTrainer(), setTaskButtons(b), showChoices(b), feedback(ok), openStats() } */
  constructor(host) {
    this.host = host;
    this.hints = HINTS_AFTER_ERROR;
    this.showTree = true;
    this.charWpm = 18;
    this.phase = 'HUB';
    this.lesson = null; this.index = 0; this.segStates = [];
    this.task = null; this.state = 'ACTIVE'; this.pos = 0; this.marks = [];
    this.failed = false; this.timedOut = false; this.hintVisible = false; this.introDone = 0; this.chosen = -1;
    this.startAt = 0; this.limitMs = 0; this.resultAt = 0; this.resultDelay = 0; this.lastCharAt = 0; this.frozen = 1;
    this.infoText = ''; this.infoClass = ''; this.paceChange = 0;
    this.demoSeq = null; this.demoCode = null; this.demoStart = 0;
    this.sprintStart = 0; this.sprintScore = 0; this.summaryAt = 0;
    this.active = false;
    $('btn-start').addEventListener('click', () => this.startLesson());
    $('btn-sprint').addEventListener('click', () => this.startSprint());
    $('btn-exit').addEventListener('click', () => this.abandon());
    $('btn-next').addEventListener('click', () => (this.phase === 'SPRINT_SUMMARY' ? this.startSprint() : this.startLesson()));
    $('btn-done').addEventListener('click', () => this.showHub());
  }

  applySettings(s) { this.hints = s.hints; this.showTree = s.trainTree; this.charWpm = s.charWpm; }
  get tr() { return this.host.trainer; }
  get a() { return this.host.alphabet(); }

  // -------------------------------------------------------------- enter / exit
  enter() {
    this.active = true;
    if ((this.phase === 'LESSON' || this.phase === 'SPRINT') && this.task) {
      if (this.phase === 'SPRINT') this.showHub(); else this.startTask(this.task);
    } else if (this.phase === 'SUMMARY' || this.phase === 'SPRINT_SUMMARY') this.render();
    else this.showHub();
  }

  exit() {
    this.active = false;
    this.stopTaskAudio();
    this.host.showChoices(false);
    this.host.setTaskButtons(false);
  }

  restartWithNewItem() { this.phase = 'HUB'; this.task = null; this.lesson = null; }

  stopTaskAudio() {
    this.host.tone.stopPlayback();
    this.host.decoder.setExpected(null);
    this.demoSeq = null;
    this.host.tree.setDemoCode(null);
  }

  // -------------------------------------------------------------- hub
  showHub() { this.stopTaskAudio(); this.phase = 'HUB'; this.task = null; this.render(); }

  renderHub() {
    const tr = this.tr;
    $('hub-title').textContent = t('train_lesson', tr.lessonsDone + 1);
    const pending = tr.pendingIntro();
    $('hub-sub').textContent = pending.length >= 2 ? t('train_new_two', pending[0], pending[1])
      : pending.length === 1 ? t('train_new_one', pending[0])
        : tr.unlocked >= tr.total() ? t('train_speed_phase') : t('train_review');
    let st = tr.timedLessons() ? t('train_hub_stats', Math.round(tr.wpm)) : t('train_hub_stats_untimed');
    const streak = tr.currentDayStreak(today());
    if (streak > 0) st += ' · ' + plural('streak', streak);
    $('hub-stats').textContent = st;
    // the path: every character in learning order (known, new in this lesson, still locked)
    const known = tr.unlocked - pending.length;
    $('hub-count').textContent = t('path_count', known, tr.total());
    $('hub-bar').style.width = `${(known / tr.total()) * 100}%`;
    $('hub-chars').innerHTML = tr.charInfo().map((c) => {
      const cls = pending.includes(c.symbol) ? 'new' : !c.unlocked ? 'off' : c.recent >= 0 && c.recent < 0.7 ? 'weak' : 'ok';
      return `<button class="pc ${cls}" type="button" tabindex="-1" data-sym="${escapeHtml(c.symbol)}">${escapeHtml(c.symbol)}</button>`;
    }).join('');
    this.showProgressTree(null);
  }

  // -------------------------------------------------------------- lesson
  startLesson() {
    this.host.tone.ensure();
    const eff = this.host.decoder.effectiveWpm();
    if (this.tr.timedLessons() && eff > 3 && this.tr.wpm > eff + 5) this.tr.setWpm(eff + 5);
    this.lesson = this.tr.buildLesson();
    this.index = 0;
    this.segStates = new Array(this.lesson.tasks.length).fill('');
    this.phase = 'LESSON';
    this.startTask(this.lesson.tasks[0]);
  }

  startSprint() {
    this.host.tone.ensure();
    this.phase = 'SPRINT';
    this.sprintStart = performance.now();
    this.sprintScore = 0;
    this.segStates = [];
    this.startTask(this.tr.sprintTask());
  }

  abandon() { this.showHub(); this.host.saveTrainer(); }

  startTask(task) {
    this.task = task;
    this.pos = 0; this.failed = false; this.timedOut = false; this.introDone = 0; this.chosen = -1; this.paceChange = 0;
    this.marks = new Array(task.text.length).fill(0);
    this.hintVisible = task.kind === Kind.INTRO || task.hint || (this.hints === HINTS_ALWAYS && sends(task));
    this.limitMs = this.tr.timeLimitMs(task, this.a);
    if (this.limitMs > 0) this.limitMs += Math.round(this.host.decoder.charGapMs());
    this.host.decoder.reset();
    this.host.tree.setActiveCode('');
    this.host.tree.setDemoCode(null);
    this.host.tree.setProgress(null, null);
    this.demoSeq = null;
    this.infoClass = '';
    const choose = task.kind === Kind.LISTEN_CHOOSE;
    this.host.showChoices(choose, choose ? task.options : null, task.text.length > 1, (i) => this.choose(i));
    switch (task.kind) {
      case Kind.INTRO:
        this.infoText = t('intro_listen'); this.infoClass = 'accent'; this.state = 'PLAYING'; this.playIntro(); break;
      case Kind.LISTEN_CHOOSE:
        this.infoText = t(task.text.length > 1 ? 'choose_prompt_word' : 'choose_prompt'); this.state = 'PLAYING'; this.playText(true); break;
      case Kind.LISTEN_SEND:
        this.infoText = t('listen_prompt'); this.state = 'PLAYING'; this.playText(true); break;
      default:
        this.infoText = this.phase === 'SPRINT' ? t('sprint_info') : t('send_prompt');
        this.state = 'ACTIVE';
        this.startAt = performance.now();
        this.lastCharAt = this.startAt;
    }
    this.updateExpected();
    this.render();
  }

  sequenceFor(text) {
    const eff = Math.min(this.tr.wpm, 30);
    return Timing.sequence(this.a, text, Math.max(this.charWpm, eff), eff);
  }

  introWpm() { return Math.max(10, Math.min(this.charWpm, 15)); }

  playIntro() {
    const code = this.a.codeOf(this.task.text);
    if (!code) { this.begin(); return; }
    const one = Timing.codeSequence(code, this.introWpm());
    this.demoSeq = [...one, 700, ...one];
    this.demoCode = code;
    const task = this.task;
    const lead = this.host.tone.play(this.demoSeq, () => { if (this.task === task && this.state === 'PLAYING') this.begin(); });
    this.demoStart = performance.now() + lead;
  }

  playText(thenBegin) {
    const task = this.task;
    this.host.tone.play(this.sequenceFor(task.text), thenBegin ? () => { if (this.task === task && this.state === 'PLAYING') this.begin(); } : null);
  }

  begin() {
    this.state = 'ACTIVE';
    this.startAt = performance.now();
    this.lastCharAt = this.startAt;
    this.demoSeq = null;
    this.host.tree.setDemoCode(null);
    if (this.task.kind === Kind.INTRO) { this.infoText = t('intro_key', Trainer.INTRO_REPEATS); this.infoClass = 'accent'; }
    else if (this.task.kind === Kind.LISTEN_SEND) this.infoText = t('listen_key');
    this.updateExpected();
    this.render();
  }

  updateExpected() {
    let exp = null;
    const tk = this.task;
    if (tk && tk.kind !== Kind.LISTEN_CHOOSE && this.state !== 'RESULT' && this.pos < tk.text.length && (this.phase === 'LESSON' || this.phase === 'SPRINT')) {
      exp = this.a.codeOf(tk.text[this.pos]);
    }
    this.host.decoder.setExpected(exp);
  }

  /** Before a key press reaches the decoder; false = ignore this press. */
  beforeKeyDown() {
    const settled = performance.now() - this.summaryAt > 1500;
    switch (this.phase) {
      case 'HUB': this.startLesson(); return this.state === 'ACTIVE';
      case 'SUMMARY': if (!settled) return false; this.startLesson(); return this.state === 'ACTIVE';
      case 'SPRINT_SUMMARY': if (!settled) return false; this.startSprint(); return true;
      default: break;
    }
    if (!this.task || this.task.kind === Kind.LISTEN_CHOOSE) return false;
    if (this.state === 'PLAYING') { this.host.tone.stopPlayback(); this.begin(); return true; }
    if (this.state === 'RESULT') {
      this.advance();
      return !!this.task && this.state === 'ACTIVE' && this.task.kind !== Kind.LISTEN_CHOOSE;
    }
    return true;
  }

  /** Back from the background (a call, another app): a code that was cut off is played again from the start. */
  resume() { if (this.active && this.state === 'PLAYING') this.replay(); }

  replay() {
    if (!this.task || (this.phase !== 'LESSON' && this.phase !== 'SPRINT')) return;
    if (this.task.kind === Kind.INTRO) {
      if (this.state === 'PLAYING') this.playIntro();
      else { const code = this.a.codeOf(this.task.text); if (code) this.host.tone.play(Timing.codeSequence(code, this.introWpm())); }
    } else this.playText(this.state === 'PLAYING');
  }

  skip() {
    if (!this.task) return;
    if (this.phase === 'SPRINT') { this.stopTaskAudio(); this.startTask(this.tr.sprintTask()); return; }
    if (this.phase !== 'LESSON') return;
    this.stopTaskAudio();
    if (this.state !== 'RESULT') { this.tr.skip(this.task); this.segStates[this.index] = 'slow'; }
    this.advance();
    this.host.saveTrainer();
  }

  choose(i) {
    const tk = this.task;
    if (!tk || tk.kind !== Kind.LISTEN_CHOOSE || this.state === 'RESULT' || this.chosen >= 0) return;
    this.chosen = i;
    this.host.tone.stopPlayback();
    const ok = tk.options[i] === tk.text;
    const correctIndex = tk.options.indexOf(tk.text);
    this.host.markChoices(correctIndex, ok ? -1 : i);
    if (!ok) this.failed = true;
    const code = this.a.codeOf(tk.text);
    if (code && tk.text.length === 1) { this.host.tree.setHintCode(code); this.host.tree.flash(code, ok ? 'good' : 'bad'); }
    const pretty = code && tk.text.length === 1 ? MorseAlphabet.pretty(code) : '';
    this.host.feedback(ok);
    if (!ok) this.playText(false);
    this.complete(ok);
    this.infoText = t(ok ? 'choose_right' : 'choose_wrong', tk.text, pretty);
    this.infoClass = ok ? 'good' : 'bad';
    this.resultDelay = ok ? 1000 : 2200;
    this.render();
  }

  onCodeChanged() { if (this.task) this.renderCode(); }

  onCharacter(code, entry) {
    const tk = this.task;
    if (!tk || (!sends(tk) && tk.kind !== Kind.INTRO)) return;
    if (this.state !== 'ACTIVE' && this.state !== 'OVERTIME') return;
    const text = tk.text;
    if (this.pos >= text.length) return;
    const intro = tk.kind === Kind.INTRO;
    const now = performance.now();
    const sym = entry ? entry.symbol : null;
    if (sym && text.startsWith(sym, this.pos)) {
      this.host.tree.flash(code, 'good');
      const units = Timing.codeUnits(code) + 3;
      const msPerUnit = (now - this.lastCharAt) / units;
      this.lastCharAt = now;
      for (let i = 0; i < sym.length; i++) {
        if (this.marks[this.pos + i] === 0) {
          this.marks[this.pos + i] = 1;
          if (!intro) this.tr.recordChar(text[this.pos + i], true, msPerUnit);
          if (this.phase === 'SPRINT') this.sprintScore++;
        }
      }
      this.pos += sym.length;
      if (intro) {
        this.introDone++;
        if (this.introDone >= Trainer.INTRO_REPEATS) { this.complete(true); return; }
        this.pos = 0;
        this.marks.fill(0);
        this.infoText = t('intro_again', Trainer.INTRO_REPEATS - this.introDone);
        this.infoClass = 'good';
      } else if (this.pos >= text.length) { this.complete(!this.failed); return; }
      else {
        this.hintVisible = tk.hint || this.hints === HINTS_ALWAYS || ((this.timedOut || this.failed) && this.hints !== HINTS_NEVER);
        if (!this.timedOut && !this.failed) { this.infoText = this.phase === 'SPRINT' ? t('sprint_info') : t('send_prompt'); this.infoClass = ''; }
      }
    } else {
      this.host.tree.flash(code, 'bad');
      this.host.feedback(false);
      if (this.marks[this.pos] === 0) {
        this.marks[this.pos] = 2;
        if (!intro) this.tr.recordChar(text[this.pos], false, -1);
      }
      this.failed = true;
      this.lastCharAt = now;
      const expected = text[this.pos];
      const expCode = this.a.codeOf(expected);
      const showExpected = intro || tk.hint || this.hints !== HINTS_NEVER;
      const sent = sym == null ? t('sent_unknown') : sym;
      this.infoText = showExpected ? t('sent_wrong', sent, expected, expCode ? MorseAlphabet.pretty(expCode) : '') : t('sent_wrong_nohint', sent);
      this.infoClass = 'bad';
      if (showExpected) {
        this.hintVisible = true;
        if (expCode && this.phase !== 'SPRINT') this.host.tone.play(Timing.codeSequence(expCode, Math.max(this.charWpm, this.tr.wpm)));
      }
    }
    this.updateExpected();
    this.render();
  }

  /** Called every frame; returns true while animation is needed. */
  tick(now) {
    if (this.phase === 'SPRINT' && this.task) {
      const left = SPRINT_MS - (now - this.sprintStart);
      if (left <= 0) { this.endSprint(); return false; }
      this.setTimer(left / SPRINT_MS, left < 10000 ? 'var(--bad)' : 'var(--accent)');
      this.renderHeader();
      if (this.state === 'RESULT' && now - this.resultAt >= this.resultDelay) this.startTask(this.tr.sprintTask());
      return true;
    }
    if (!this.task || this.phase !== 'LESSON') return false;
    switch (this.state) {
      case 'PLAYING':
        if (this.demoSeq) { this.host.tree.setDemoCode(this.demoPrefix(now)); return true; }
        return false;
      case 'ACTIVE':
        if (this.limitMs > 0) {
          if (now - this.startAt >= this.limitMs) {
            this.state = 'OVERTIME';
            this.timedOut = true;
            if (this.hints !== HINTS_NEVER) this.hintVisible = true;
            this.infoText = t('time_up'); this.infoClass = 'warn';
            this.render();
          } else this.updateTimer(now);
          return true;
        }
        return false;
      case 'RESULT':
        if (now - this.resultAt >= this.resultDelay) this.advance();
        return true;
      default: return false;
    }
  }

  demoPrefix(now) {
    const tt = now - this.demoStart;
    if (tt < 0) return '';
    const len = this.demoCode.length, one = len * 2 - 1;
    let started = 0, acc = 0;
    for (let i = 0; i < this.demoSeq.length; i++) {
      const tone = i < one ? i % 2 === 0 : i > one && (i - one - 1) % 2 === 0;
      if (tone && tt >= acc) started++;
      acc += this.demoSeq[i];
    }
    const k = started <= len ? started : started - len;
    return this.demoCode.slice(0, Math.min(k, len));
  }

  complete(success) {
    const now = performance.now();
    this.frozen = this.limitMs > 0 && this.state === 'ACTIVE' ? Math.max(0, 1 - (now - this.startAt) / this.limitMs) : 0;
    const r = { correct: success, timedOut: this.timedOut, timeRatio: this.limitMs > 0 ? (now - this.startAt) / this.limitMs : -1, ms: now - this.startAt };
    this.paceChange = this.tr.finishTask(this.task, r);
    this.state = 'RESULT';
    this.resultAt = now;
    this.host.decoder.setExpected(null);
    if (this.phase === 'LESSON' && this.index < this.segStates.length) this.segStates[this.index] = !success ? 'miss' : this.timedOut ? 'slow' : 'ok';
    const praise = () => { const p = t('praise'); return p[Math.floor(Math.random() * p.length)]; };
    if (this.task.kind === Kind.INTRO) { this.infoText = t('intro_done', this.task.text); this.infoClass = 'good'; this.resultDelay = 1100; }
    else if (this.phase === 'SPRINT') { this.infoText = praise(); this.infoClass = 'good'; this.resultDelay = 250; }
    else if (this.task.kind !== Kind.LISTEN_CHOOSE) {
      if (success && !this.timedOut) { this.infoText = t('result_time', praise(), ((now - this.startAt) / 1000).toFixed(1)); this.infoClass = 'good'; this.resultDelay = 850; }
      else { this.infoText = t(this.timedOut && success ? 'result_slow' : 'result_error', this.task.text); this.infoClass = 'warn'; this.resultDelay = 1700; }
      if (this.paceChange > 0.25) this.infoText += '  ·  ' + t('pace_up', Math.round(this.tr.wpm));
      else if (this.paceChange < -0.25) this.infoText += '  ·  ' + t('pace_down', Math.round(this.tr.wpm));
    }
    this.hintVisible = false;
    this.host.saveTrainer();
    this.render();
  }

  advance() {
    if (this.phase === 'SPRINT') { this.startTask(this.tr.sprintTask()); return; }
    if (this.phase !== 'LESSON' || !this.lesson) return;
    this.index++;
    if (this.index < this.lesson.tasks.length) this.startTask(this.lesson.tasks[this.index]);
    else this.finishLesson();
  }

  finishLesson() {
    this.stopTaskAudio();
    const res = this.tr.finishLesson(today());
    this.phase = 'SUMMARY';
    this.summaryAt = performance.now();
    this.task = null;
    this.host.showChoices(false);
    $('sum-title').textContent = t('summary_title', res.number);
    const stars = $('sum-stars');
    stars.hidden = false;
    stars.innerHTML = [1, 2, 3].map((i) => `<svg class="ic ${i <= res.stars ? 'on' : 'off'}"><use href="#i-star"/></svg>`).join('');
    const sec = Math.round(res.ms / 1000);
    const dur = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    $('sum-line').textContent = t('summary_line', res.accuracy, Math.round(this.host.decoder.effectiveWpm()), dur);
    const note = res.unlocked ? t('summary_unlocked', res.unlocked) : res.allUnlocked ? t('summary_all') : res.needAccuracy ? t('summary_need_accuracy') : t('summary_need_practice');
    const n = $('sum-note');
    n.textContent = note;
    n.style.color = res.unlocked ? 'var(--good-ink)' : '';
    $('btn-next').textContent = t('btn_next');
    this.host.feedback(true);
    this.host.saveTrainer();
    this.render();
    this.showProgressTree(res.unlocked);
    if (res.unlocked) { const code = this.a.codeOf(res.unlocked); if (code) this.host.tree.flash(code, 'mark'); }
  }

  showProgressTree(next) {
    const tr = this.tr;
    const pending = tr.pendingIntro();
    const learned = new Set(tr.order.slice(0, tr.unlocked).filter((c) => !pending.includes(c)));
    const up = next || (pending.length ? pending[0] : tr.upcoming());
    this.host.tree.setProgress(learned, up);
    this.host.tree.setHintCode(null);
    this.host.tree.setActiveCode('');
    this.host.tree.setAlpha(1);
  }

  endSprint() {
    this.stopTaskAudio();
    const record = this.tr.recordSprint(this.sprintScore, performance.now() - this.sprintStart);
    this.phase = 'SPRINT_SUMMARY';
    this.summaryAt = performance.now();
    this.task = null;
    $('sum-title').textContent = t('sprint_title');
    $('sum-stars').hidden = true;
    $('sum-line').textContent = plural('chars', this.sprintScore);
    const n = $('sum-note');
    n.textContent = record ? t('sprint_new_best') : t('sprint_best', this.tr.bestSprint);
    n.style.color = record ? 'var(--good-ink)' : '';
    $('btn-next').textContent = t('btn_again');
    this.host.feedback(true);
    this.host.saveTrainer();
    this.render();
  }

  // -------------------------------------------------------------- rendering
  render() {
    if (!this.active) return;
    const inTask = (this.phase === 'LESSON' || this.phase === 'SPRINT') && !!this.task;
    $('train-hub').hidden = this.phase !== 'HUB';
    $('train-task').hidden = !inTask;
    $('train-summary').hidden = !(this.phase === 'SUMMARY' || this.phase === 'SPRINT_SUMMARY');
    this.host.setTaskButtons(inTask);
    if (!inTask) {
      this.host.showChoices(false);
      $('task-code').innerHTML = '';
      this.host.decoder.setExpected(null);
    }
    if (this.phase === 'HUB') { this.renderHub(); return; }
    if (!inTask) { this.showProgressTree(null); return; }
    this.renderHeader();
    const seg = $('segments');
    seg.style.visibility = this.phase === 'LESSON' ? 'visible' : 'hidden';
    if (this.phase === 'LESSON') seg.innerHTML = this.segStates.map((s, i) => `<i class="${s || (i === this.index ? 'cur' : '')}"></i>`).join('');

    const tk = this.task, text = tk.text;
    const reveal = !listens(tk) || this.state === 'RESULT' || this.timedOut || (this.failed && this.hints !== HINTS_NEVER) || this.chosen >= 0;
    const target = $('task-target');
    target.classList.toggle('long', text.length > 7);
    if (tk.kind === Kind.LISTEN_CHOOSE && !reveal) target.innerHTML = '<span class="c-dim">?</span>';
    else {
      let html = '';
      for (let i = 0; i < text.length; i++) {
        const done = i < this.pos;
        const ch = done || reveal ? escapeHtml(text[i]) : '•';
        let col;
        if (tk.kind === Kind.LISTEN_CHOOSE) col = this.failed ? 'c-bad' : 'c-good';
        else if (done) col = this.marks[i] === 2 ? 'c-warn' : 'c-good';
        else if (i === this.pos && this.state !== 'RESULT') col = this.marks[i] === 2 ? 'c-bad' : 'c-text';
        else col = 'c-dim';
        const cur = i === this.pos && (this.state === 'ACTIVE' || this.state === 'OVERTIME') && tk.kind !== Kind.LISTEN_CHOOSE ? ' cur' : '';
        html += `<span class="${col}${cur}">${ch}</span>`;
      }
      target.innerHTML = html;
    }
    const info = $('task-info');
    info.textContent = this.infoText;
    info.className = 'info ' + this.infoClass;
    this.renderCode();
    this.updateTimer(performance.now());
    if (this.host.scheduleFrame) this.host.scheduleFrame();
  }

  renderCode() {
    const tk = this.task;
    if (!tk) return;
    const text = tk.text;
    let hint = null;
    if (this.hintVisible && this.state !== 'RESULT' && this.pos < text.length && tk.kind !== Kind.LISTEN_CHOOSE && this.state !== 'PLAYING') {
      const exp = text[this.pos];
      hint = this.a.codeOf(exp);
      if (hint) this.host.renderCode($('task-code'), hint, exp, 'good');
    }
    if (!hint) {
      if (tk.kind === Kind.LISTEN_CHOOSE && this.chosen >= 0 && text.length === 1) this.host.renderCode($('task-code'), this.a.codeOf(text) || '', text, '');
      else this.host.renderCode($('task-code'), this.host.decoder.code, null, '');
    }
    if (tk.kind !== Kind.LISTEN_CHOOSE) this.host.tree.setHintCode(hint);
    const treeOn = this.showTree || hint != null || tk.kind === Kind.INTRO || this.chosen >= 0;
    this.host.tree.setAlpha(treeOn ? 1 : 0.06);
  }

  renderHeader() {
    if (!this.task) return;
    if (this.phase === 'SPRINT') {
      const left = Math.max(0, SPRINT_MS - (performance.now() - this.sprintStart));
      $('task-label').textContent = t('sprint_header', Math.ceil(left / 1000), plural('chars', this.sprintScore));
      $('task-count').textContent = '';
      return;
    }
    const kinds = { INTRO: 'kind_intro', SEND_CHAR: 'kind_send_char', SEND_WORD: 'kind_send_word', LISTEN_CHOOSE: 'kind_listen_choose', LISTEN_SEND: 'kind_listen_send' };
    $('task-label').textContent = `${t('train_lesson', this.lesson.number)} · ${t(kinds[this.task.kind])}`;
    $('task-count').textContent = `${this.index + 1}/${this.lesson.tasks.length}`;
  }

  setTimer(frac, color) {
    const f = $('timer-fill');
    f.style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`;
    f.style.background = color;
  }

  updateTimer(now) {
    if (this.phase === 'SPRINT') return;
    if (!this.task || this.limitMs <= 0) { this.setTimer(0, 'transparent'); return; }
    switch (this.state) {
      case 'PLAYING': this.setTimer(1, 'var(--text3)'); break;
      case 'ACTIVE': { const f = 1 - (now - this.startAt) / this.limitMs; this.setTimer(f, f < 0.25 ? 'var(--bad)' : 'var(--accent)'); break; }
      case 'OVERTIME': this.setTimer(0, 'var(--bad)'); break;
      default: this.setTimer(this.frozen, this.failed ? 'var(--warn)' : 'var(--good)');
    }
  }
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
