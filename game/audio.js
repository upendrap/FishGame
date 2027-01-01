// All sound is made in code, so there are no audio files to load.
let ac, out, music, wind, windG, on = true;
export function start() {
  if (ac) { ac.resume?.(); return; }
  try {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    out = ac.createGain(); out.gain.value = on ? .7 : 0; const c = ac.createDynamicsCompressor(); out.connect(c).connect(ac.destination);
    const d = ac.createDelay(1), f = ac.createGain(), lp = ac.createBiquadFilter(); d.delayTime.value = .33; f.gain.value = .38; lp.frequency.value = 1800;
    music = ac.createGain(); music.gain.value = .5; music.connect(out); music.connect(d); d.connect(lp).connect(f).connect(d); lp.connect(out);
    const b = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), a = b.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    const s = ac.createBufferSource(); s.buffer = b; s.loop = true; wind = ac.createBiquadFilter(); wind.type = 'lowpass'; wind.frequency.value = 250; windG = ac.createGain(); windG.gain.value = .12; s.connect(wind).connect(windG).connect(out); s.start();
    tune();
  } catch { ac = null; }
}
export function enable(v) { on = v; if (ac) out.gain.setTargetAtTime(v ? .7 : 0, ac.currentTime, .05); }
export function pause(v) { if (ac) v ? ac.suspend() : ac.resume(); }
export function speed(k) { if (ac) { wind.frequency.setTargetAtTime(220 + k * 1500, ac.currentTime, .1); windG.gain.setTargetAtTime(.1 + k * .28, ac.currentTime, .1); } }
function note(f, t, len, type = 'sine', g = .2, to, dest) { const o = ac.createOscillator(), v = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + len); v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + .012); v.gain.exponentialRampToValueAtTime(.0008, t + len); o.connect(v).connect(dest || out); o.start(t); o.stop(t + len + .03); }
const hz = n => 440 * 2 ** ((n - 69) / 12), PENTA = [0, 2, 4, 7, 9];
// Gentle bouncy tune: marimba over soft chords
function tune() {
  const ch = [[60, 64, 67], [57, 60, 64], [65, 69, 72], [67, 71, 74]], mel = [7, 0, 4, 2, 7, 9, 4, 0, 9, 7, 4, 0, 2, 4, 7, 2]; let st = 0, next = ac.currentTime + .1;
  setInterval(() => { if (ac.state !== 'running') return; if (next < ac.currentTime - 1) next = ac.currentTime + .05;
    while (next < ac.currentTime + .25) { const c = ch[Math.floor(st / 16) % 4], k = st % 16;
      if (k === 0) c.forEach(n => note(hz(n - 12), next, 3.4, 'triangle', .07, 0, music));
      if (k % 8 === 0 || k % 8 === 5) note(hz(c[0] - 24), next, .5, 'sine', .22, 0, music);
      if ([0, 3, 6, 8, 11, 14].includes(k)) note(hz(c[Math.floor(k / 3) % 3] + 12), next, .35, 'sine', .11, 0, music);
      if (st % 128 > 31 && k % 2 === 0 && (k * 7 + st) % 5 < 3) note(hz(72 + mel[(st / 2 | 0) % 16]), next, .45, 'triangle', .085, 0, music);
      next += .17; st++; } }, 60);
}
const play = fn => (...a) => { if (ac && on && ac.state === 'running') fn(ac.currentTime, ...a); };
export const coin = play((t, n) => { const k = Math.min(n, 14), f = hz(76 + PENTA[k % 5] + 12 * Math.floor(k / 5)); note(f, t, .12, 'triangle', .16); note(f * 1.5, t + .06, .3, 'sine', .16); });
export const dash = play(t => { note(180, t, .28, 'sine', .3, 620); note(900, t, .15, 'triangle', .05, 300); });
export const nitro = play(t => { note(90, t, 1.1, 'sawtooth', .13, 700); [0, 4, 7, 12].forEach((n, i) => note(hz(67 + n), t + i * .07, .35, 'square', .05)); });
export const power = play(t => [0, 7, 12, 16].forEach((n, i) => note(hz(64 + n), t + i * .08, .4, 'triangle', .15)));
export const boing = play(t => { note(160, t, .5, 'sine', .4, 520); note(240, t + .08, .4, 'triangle', .12, 90); });
export const bump = play(t => { note(200, t, .25, 'square', .1, 70); note(120, t, .3, 'sine', .3, 50); });
export const secret = play(t => [0, 4, 7, 11, 12, 16, 19].forEach((n, i) => note(hz(72 + n), t + i * .09, .8, 'sine', .16)));
export const win = play(t => [0, 4, 7, 12, 7, 12, 16, 19, 24].forEach((n, i) => note(hz(60 + n), t + i * .12, .7, 'triangle', .18)));
