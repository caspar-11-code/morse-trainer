/*!
Required Notice: Copyright 2026 Kacper (KWH), https://morse.gamestheory.org/
License: PolyForm Noncommercial 1.0.0, https://github.com/caspar-11-code/morse-trainer/blob/main/LICENSE
*/
// Sidetone and playback with WebAudio (soft 5 ms edges, no clicks). The context starts on the first user gesture.
export class ToneEngine {
  constructor() {
    this.ctx = null;
    this.freq = 650;
    this.volume = 0.6;
    this.enabled = true;
    this.keyOsc = null;
    this.keyGain = null;
    this.playNodes = [];
    this.playTimer = 0;
    this.playing = false;
  }

  ensure() {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.applySession();
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 1 : 0;
      this.master.connect(this.ctx.destination);
    }
    // an iPhone also has the state "interrupted" (a call, another app), so everything but "running" is woken up
    if (this.ctx.state !== 'running') this.ctx.resume()?.catch?.(() => { /* still on the phone: the next tap tries again */ });
    return this.ctx;
  }

  /** iPhone and iPad: a page is silent when the ring switch is on silent, unless it says that it plays sound on purpose.
      With the sound turned off here the page must not stop music from other apps, hence "ambient". */
  applySession() {
    try { if (navigator.audioSession) navigator.audioSession.type = this.enabled ? 'playback' : 'ambient'; } catch (e) { /* older system */ }
  }

  /** The page goes to the background: let go of the sound, so an iPhone does not leave it stuck, and other apps can play. */
  sleep() {
    this.keyOff(true);
    this.stopPlayback();
    if (this.ctx?.state === 'running') this.ctx.suspend()?.catch?.(() => { /* already interrupted */ });
  }

  /** Back in front. Resolves when the sound runs again; a browser that wants a tap first gets it with the next key press, so no longer than 0.6 s. */
  wake() {
    if (!this.ctx || this.ctx.state === 'closed') return Promise.resolve();
    // asked even when the state still says "running": the pause from sleep() may be on its way
    const ready = Promise.resolve(this.ctx.resume()).catch(() => { /* the next tap tries again */ });
    return Promise.race([ready, new Promise((r) => { setTimeout(r, 600); })]);
  }

  /** Muting works at once, also in the middle of a played code (its timing goes on, so a lesson never stalls). */
  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 1 : 0;
    if (this.ctx) this.applySession();
  }

  latencyMs() { return this.ctx ? Math.round(((this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000) : 0; }
  level() { return this.enabled ? 0.28 * this.volume * this.volume : 0; }

  keyOn() {
    const ctx = this.ensure();
    if (!ctx || !this.enabled) return;
    this.stopPlayback();
    this.keyOff(true);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = this.freq;
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(this.level(), t + 0.005);
    osc.connect(g).connect(this.master);
    osc.start(t);
    this.keyOsc = osc;
    this.keyGain = g;
  }

  keyOff(immediate) {
    if (!this.keyOsc || !this.ctx) return;
    const t = this.ctx.currentTime;
    const end = immediate ? t + 0.003 : t + 0.006;
    this.keyGain.gain.cancelScheduledValues(t);
    this.keyGain.gain.setValueAtTime(this.keyGain.gain.value, t);
    this.keyGain.gain.linearRampToValueAtTime(0, end);
    this.keyOsc.stop(end + 0.01);
    this.keyOsc = null;
    this.keyGain = null;
  }

  /** seq: [tone, silence, tone, …] ms; onDone after the last element. */
  play(seq, onDone) {
    const ctx = this.ensure();
    this.stopPlayback();
    let total = 0;
    for (const v of seq) total += v;
    this.playing = true;
    if (ctx && this.enabled && seq.length) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = this.freq;
      const start = ctx.currentTime + 0.05;
      g.gain.setValueAtTime(0, start);
      let at = start;
      const lv = this.level();
      for (let i = 0; i < seq.length; i++) {
        const d = seq[i] / 1000;
        if (i % 2 === 0) {
          g.gain.setValueAtTime(0, at);
          g.gain.linearRampToValueAtTime(lv, at + 0.005);
          g.gain.setValueAtTime(lv, Math.max(at + 0.005, at + d - 0.005));
          g.gain.linearRampToValueAtTime(0, at + d);
        }
        at += d;
      }
      osc.connect(g).connect(this.master);
      osc.start(start);
      osc.stop(at + 0.05);
      this.playNodes = [osc, g];
    }
    const delay = total + 50 + this.latencyMs();
    this.playTimer = setTimeout(() => {
      this.playing = false;
      this.playNodes = [];
      if (onDone) onDone();
    }, delay);
    return 50 + this.latencyMs();
  }

  stopPlayback() {
    clearTimeout(this.playTimer);
    this.playing = false;
    if (this.playNodes.length && this.ctx) {
      const [osc, g] = this.playNodes;
      const t = this.ctx.currentTime;
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(0, t);
      try { osc.stop(t + 0.01); } catch (e) { /* already stopped */ }
    }
    this.playNodes = [];
  }
}
