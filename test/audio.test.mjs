// Run: node test/audio.test.mjs
// The sound engine on a stand-in for an iPhone: ring switch, calls, other apps, tabs in the background.
import { ToneEngine } from '../js/audio.js';

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('FAIL', msg); } };

const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
let made = [], refuse = false;
class FakeContext {
  constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; this.calls = []; this.osc = 0; made.push(this); }
  resume() { this.calls.push('resume'); if (refuse) return Promise.reject(new Error('InvalidStateError')); this.state = 'running'; return Promise.resolve(); }
  suspend() { this.calls.push('suspend'); this.state = 'suspended'; return Promise.resolve(); }
  createGain() { return { gain: param(), connect: (x) => x }; }
  createOscillator() { this.osc++; return { frequency: param(), connect: (x) => x, start() {}, stop() {} }; }
}
globalThis.window = { AudioContext: FakeContext };
const phone = (audioSession) => { Object.defineProperty(globalThis, 'navigator', { value: { audioSession }, configurable: true }); made = []; refuse = false; return new ToneEngine(); };
let unhandled = 0;
process.on('unhandledRejection', () => { unhandled++; });

// --- the ring switch: sound is declared as playback before the context exists, and only when sound is on
let session = { type: 'auto' }, tone = phone(session);
ok(session.type === 'auto', 'nothing is claimed before the first tap');
tone.keyOn();
ok(session.type === 'playback', 'sound on: heard also with the ring switch on silent');
ok(made.length === 1 && made[0].state === 'running' && made[0].osc === 1, 'the first tap starts the sound');
tone.setEnabled(false);
ok(session.type === 'ambient', 'sound off: music from other apps keeps playing');
tone.setEnabled(true);
ok(session.type === 'playback', 'sound on again');
session = { type: 'auto' }; tone = phone(session); tone.setEnabled(false); tone.ensure();
ok(session.type === 'ambient', 'a page opened with the sound off does not take over the speaker');

// --- a call: the iPhone puts the context into "interrupted"
session = { type: 'auto' }; tone = phone(session); tone.keyOn(); tone.keyOff();
made[0].state = 'interrupted'; tone.keyOn();
ok(made[0].state === 'running' && made[0].osc === 2, 'the first press after a call sounds again');
made[0].state = 'interrupted'; refuse = true; tone.keyOn(); tone.keyOff();
ok(made[0].state === 'interrupted', 'during the call nothing breaks');
refuse = false; tone.keyOn();
ok(made[0].state === 'running', 'and it comes back with the next press');

// --- background and back
let ended = 0; tone.play([1, 1, 1], () => { ended++; });
tone.sleep();
ok(made[0].state === 'suspended' && !tone.playing, 'in the background the sound is let go');
await new Promise((r) => setTimeout(r, 120));
ok(ended === 0, 'a code cut off by the background does not count as played');
tone.wake();
ok(made[0].state === 'running', 'back in front the sound is ready');
made[0].calls = []; made[0].state = 'running'; tone.wake();
ok(made[0].calls.includes('resume'), 'a quick return is not lost while the pause is still on its way');
refuse = true; let back = 0; await tone.wake().then(() => { back++; }); refuse = false;
ok(back === 1, 'a refused return does not block the lesson');
made[0].state = 'closed'; tone.keyOn();
ok(made.length === 2, 'a closed context is replaced');

// --- browsers without the audio session, and without any sound
tone = phone(undefined); tone.keyOn(); tone.sleep(); tone.wake();
ok(made[0].state === 'running', 'works without navigator.audioSession');
tone = phone(Object.freeze({ type: 'auto' })); tone.keyOn();
ok(made[0].osc === 1, 'a session that cannot be changed does not stop the sound');
tone = phone(undefined); tone.sleep(); tone.wake();
ok(made.length === 0, 'the background does not create a context before the first tap');
globalThis.window = {}; tone = phone(undefined); tone.keyOn(); tone.sleep(); tone.wake();
ok(tone.ensure() === null, 'no Web Audio: silent, no error');

await new Promise((r) => setTimeout(r, 20));
ok(unhandled === 0, 'no unhandled rejections');
console.log(`${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
