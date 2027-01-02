// Little fish, big sea: controls, rules and the main loop.
import * as THREE from 'three';
import { U, SURF, PHONE, Post, bubbleMat, speckMat, mat } from './shaders.js';
import { build, path, near, tangent, ground, tubeR, TUBE, N, END, LEN, finGeo, clamp, rnd } from './world.js';
import { Herd } from './herd.js';
import { pose, ease, rest, show as gestures } from './pose.js';
import * as A from './audio.js';
import * as Tilt from './tilt.js';

const $ = id => document.getElementById(id);
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------- feel: change these to tune the game ----------
const T = {
  swim: 12, grip: 5.5,            // normal speed, how fast you respond
  dash: 30, dashTime: .32, dashCool: 1.5,
  nitro: 37, nitroTime: 2.6, magnetTime: 9, magnetR: 15,
  camDist: 5, camUp: 1.7, camTilt: -.05, fishSize: .66, // third person: how far back, how high, how much it looks up, how small you are
  fov: 74, medals: [40, 60, 100], // gold, silver, bronze times in seconds
};

const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('littlefish.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('littlefish.' + k, JSON.stringify(v)); } catch {} } };
const opt = store.get('opt', { easy: false, calm: matchMedia('(prefers-reduced-motion: reduce)').matches, sound: true });
const touch = matchMedia('(pointer: coarse)').matches;

let renderer, post, scene, cam, W, fins, bub, specks, scale = 1;
let heroWave = 0, cheered = 0;
let state = 'load', easy = false, mode = 'swim', herd; // mode: 'swim' = race home, 'herd' = the school run
const pos = V3(), vel = V3(), look = { yaw: 0, pitch: 0, sy: 0, sp: 0 };
let t = 0, run = 0, coins = 0, secrets = 0, combo = 0, comboT = 0, dashT = 0, dashC = 0, nitro = 0, magnet = 0, kick = 0, wrong = 0, idx = 0, far = 0, bumpT = 0, blur = 0, fov = T.fov, finPh = 0, winT = 0, attract = 60;
const keys = {}, ptr = { x: 0, y: 0, on: false }, pad = { x: 0, y: 0, lx: 0, ly: 0, up: 0, dash: false, was: {} };
const tmp = V3(), tmp2 = V3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), ONE = V3(1, 1, 1);

// ---------- bubbles ----------
const BN = 320; const bp = { i: 0, p: new Float32Array(BN * 3), a: new Float32Array(BN * 2), v: Array.from({ length: BN }, () => V3()) };
function bubble(p, n, spread = 1, size = .25, rise = 2) { for (let k = 0; k < n; k++) { const i = bp.i = (bp.i + 1) % BN; bp.p.set([p.x + rnd(-spread, spread), p.y + rnd(-spread, spread), p.z + rnd(-spread, spread)], i * 3); bp.a.set([size * rnd(.4, 1.3), rnd(.8, 1.8)], i * 2); bp.v[i].set(rnd(-2, 2), rise * rnd(.5, 1.6), rnd(-2, 2)); } }

function init() {
  renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.autoClear = true;
  THREE.ColorManagement.enabled = true;
  post = new Post(renderer); scene = new THREE.Scene(); cam = new THREE.PerspectiveCamera(T.fov, 1, .15, 150); scene.add(cam); cam.layers.enable(1);
  W = build(scene); post.cast = W.cast; herd = new Herd({ W, pos, vel, look, A, say, bubble, gotCoin, eye: cam.position, waveBack: () => { heroWave = 1.5; }, easy: () => easy, time: () => t });
  // your own fins
  const fg = finGeo(), fm = mat({ double: 1, trans: .6, rim: .3, glow: .04 }); fins = new THREE.Group();
  for (const s of [-1, 1]) { const h = new THREE.Group(), f = new THREE.Mesh(fg, fm); f.scale.set(s * .5, .42, .42); h.add(f); h.position.set(s * .62, -.52, -1.02); h.userData.s = s; f.frustumCulled = false; f.layers.set(1); fins.add(h); } cam.add(fins);
  const px = { value: 900 };
  const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.BufferAttribute(bp.p, 3)); bg.setAttribute('aInfo', new THREE.BufferAttribute(bp.a, 2)); bub = new THREE.Points(bg, bubbleMat(px)); bub.frustumCulled = false; bub.layers.set(1); scene.add(bub);
  const sg = new THREE.BufferGeometry(), sp = new Float32Array(3600); for (let i = 0; i < 3600; i++) sp[i] = rnd(44); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); specks = new THREE.Points(sg, speckMat(px)); specks.frustumCulled = false; specks.layers.set(1); scene.add(specks);
  init.px = px; const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info'); gpu = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ''); timer.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); timer.gl = gl;
  addEventListener('resize', resize); quality(); reset();
}
// ---------- graphics level: 0 Auto, 1 Ultra, 2 Max ----------
let gpu = '', level = -1; const GFX = ['Auto', 'Ultra', 'Max'];
// Until you choose, the strongest cards start on Max and everything else on Auto
const wanted = () => touch ? 0 : opt.gfx ?? (/RTX\s*(40[89]0|4070|50[789]0)/i.test(gpu) ? 2 : 0);
function quality() {
  const l = wanted(); if (l === level) return; level = l; slow = 0;
  scale = touch ? .85 : 1; post.lite = touch; // phones start lighter; Auto lowers these further if needed, Ultra and Max never do
  post.quality(l); W.detail(l, post.lite); resize();
}
function resize() {
  loop.at = 0; // draw again at once, even when paused
  const w = innerWidth || 2, h = innerHeight || 2, d = devicePixelRatio || 1;
  // Ultra and Max draw more pixels than the screen has, then shrink the picture (up to about 8 and 16 million)
  const pr = level > 0 ? Math.min(d * [0, 1.5, 2][level], Math.sqrt([0, 8.3e6, 16.6e6][level] / (w * h))) : Math.min(d, 1.5) * scale;
  renderer.setPixelRatio(pr); renderer.setSize(w, h, false); const W2 = Math.max(4, w * pr | 0), H2 = Math.max(4, h * pr | 0); post.size(W2, H2); init.px.value = H2 * .7; cam.aspect = w / h; cam.updateProjectionMatrix();
}
function reset() {
  pos.copy(path[8]); vel.set(0, 0, 0); const d = tangent(8); look.yaw = look.sy = Math.atan2(-d.x, -d.z); look.pitch = look.sp = 0;
  run = coins = secrets = combo = comboT = dashT = dashC = nitro = magnet = kick = wrong = far = bumpT = winT = 0; idx = 8;
  for (const c of W.coins) { c.got = false; c.pop = 0; c.p.copy(c.base); } for (const s of W.secrets) { s.got = false; s.m.visible = true; } for (const c of W.clams) { c.taken = false; c.open = 0; } for (const p of W.powers) { p.back = 0; p.g.visible = true; }
  W.crab.pos.copy(W.crab.home); if (mode === 'herd') { const s = W.school.p; look.yaw = look.sy = Math.atan2(-(s.x - pos.x), -(s.z - pos.z)) - .12; herd.start(); } else herd.hide();
}

// ---------- screens ----------
let msgT = 0; const say = (s, sec = 1.6) => { $('msg').textContent = s; $('msg').classList.add('on'); msgT = sec; };
const herdTips = [[0, touch ? 'You swim by yourself. Drag to steer.' : 'Move the mouse to look. Hold W to swim.'], [5, 'Swim up to a house in the same colour as a little fish to drop it off.'], [11, 'If one wanders off, follow its name tag and swim up to it.'], [17, '']];
const tips = [[0, touch ? 'You swim by yourself. Drag to steer.' : 'Move the mouse to look. Hold W to swim.'], [5, touch ? 'Tap Dash for a burst of speed.' : 'Press Shift or click to dash. Coins you hit while dashing refill it.'], [11, 'Three golden shells are hidden off the path.'], [16, '']];
function show(s) {
  state = s; for (const k of ['menu', 'pause', 'won']) $(k).hidden = k !== s; $('hud').hidden = s !== 'play'; $('tDash').hidden = $('tPause').hidden = !(touch && s === 'play'); $('load').hidden = true;
  $('c').style.cursor = s === 'play' ? 'none' : ''; if (s !== 'play' && document.pointerLockElement) document.exitPointerLock();
}
let lockFail = false, lockAt = 0;
function lock() { if (touch) return; try { const p = $('c').requestPointerLock?.(); lockAt = performance.now(); p?.catch?.(() => { if (!document.pointerLockElement && performance.now() - lockAt < 400) lockFail = true; }); } catch { lockFail = true; } }
function play(fresh) { if (fresh) reset(); Tilt.center(look.pitch); if (touch && opt.tilt) tiltOn(); A.start(); A.pause(false); for (const k in keys) keys[k] = false; ptr.x = ptr.y = 0; show('play'); document.activeElement?.blur(); lock(); if (fresh) say(mode === 'herd' ? "School's out! Take everyone home." : 'Find your way home!', mode === 'herd' ? 3 : 2); }
function pause() { if (state === 'play') { show('pause'); A.pause(true); $('resume').focus(); } }
// Tilt steering. The first tap may reload the page while permission is saved,
// so the choice is stored first.
async function tiltOn() { const ok = await Tilt.start(); if (!opt.tilt) return Tilt.stop(); if (ok) Tilt.center(look.pitch); else { opt.tilt = false; setOpt(); note("Tilt isn't available here. Open the game in Safari and allow motion. You can still drag to steer."); if (state === 'play') say('Drag to steer', 2); } return ok; }
const note = s => { for (const p of 'op') { $(p + 'Note').textContent = s; $(p + 'Note').hidden = !s; } };
for (const p of 'op') $(p + 'Tilt').onclick = async () => { opt.tilt = !opt.tilt; setOpt(); if (!opt.tilt) { Tilt.stop(); return note(''); } note('Checking the motion sensor'); await Tilt.allow(); if (await tiltOn()) note('Tilt is on. Hold the phone comfortably, then start. Lock your screen rotation so the view stays put.'); };
$('tPause').onclick = () => pause();
const flipView = () => { opt.first = !opt.first; setOpt(); };
const rtOn = () => !touch && (opt.rt ?? wanted() > 0), flipRT = () => { if (touch) return; opt.rt = !rtOn(); setOpt(); if (state === 'play') say(opt.rt ? 'Ray tracing on' : 'Ray tracing off', 1); };
const flipFish = () => { opt.fisheye = !opt.fisheye; setOpt(); };
const fpsOn = () => opt.fps ?? !touch, flipFps = () => { opt.fps = !fpsOn(); setOpt(); };
function setOpt() { for (const p of 'op') { $(p + 'Tilt').hidden = !touch; $(p + 'Tilt').setAttribute('aria-pressed', !!opt.tilt); $(p + 'Easy').hidden = touch; $(p + 'Gfx').hidden = $(p + 'Rt').hidden = touch; $(p + 'Gfx').textContent = 'Graphics: ' + GFX[wanted()]; $(p + 'Gfx').setAttribute('aria-pressed', wanted() > 0); } $('fps').hidden = !fpsOn(); $('keys').hidden = touch; $('fingers').hidden = !touch; easy = opt.easy || touch; for (const [k, v] of [['Easy', opt.easy], ['Calm', opt.calm], ['Sound', opt.sound], ['Sketch', !!opt.sketch], ['Fps', fpsOn()], ['View', !!opt.first], ['Fish', !!opt.fisheye], ['Rt', rtOn()]]) for (const p of 'op') $(p + k).setAttribute('aria-pressed', v); document.body.classList.toggle('sketch', !!opt.sketch); document.body.classList.toggle('third', !opt.first); if (W) for (const j of W.jellies) j.m.material.depthWrite = !!opt.sketch; // gives the see-through jellies an outline to draw
   A.enable(opt.sound); store.set('opt', opt); }
for (const [k, v] of [['Easy', 'easy'], ['Calm', 'calm'], ['Sound', 'sound'], ['Sketch', 'sketch']]) for (const p of 'op') $(p + k).onclick = () => { opt[v] = !opt[v]; setOpt(); };
for (const p of 'op') { $(p + 'Fps').onclick = flipFps; $(p + 'View').onclick = flipView; $(p + 'Fish').onclick = flipFish; $(p + 'Rt').onclick = flipRT; $(p + 'Gfx').onclick = () => { opt.gfx = (wanted() + 1) % 3; setOpt(); quality(); }; }
$('again1').onclick = $('again2').onclick = () => play(true);
$('play').onclick = () => { mode = 'swim'; play(true); }; $('herd').onclick = () => { mode = 'herd'; play(true); }; $('menu1').onclick = $('menu2').onclick = () => { mode = 'swim'; reset(); show('menu'); $('play').focus(); }; $('resume').onclick = () => play(false);

// ---------- input ----------
const GAME = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyC', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
addEventListener('keydown', e => { if (e.code === 'Escape' || e.code === 'KeyP') { if (state === 'play') pause(); else if (state === 'pause' && !e.repeat) play(false); return; } if (e.code === 'KeyR' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) return flipRT(); if (e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) return flipFps(); if (e.code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) return flipView(); if (e.code === 'KeyG' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) return flipFish(); if (state !== 'play' || e.ctrlKey || e.metaKey || !GAME.includes(e.code)) return; e.preventDefault(); if (!e.repeat && e.code.startsWith('Shift')) dash(); keys[e.code] = true; });
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', pause); document.addEventListener('visibilitychange', () => document.hidden && pause());
document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) lockFail = false; if (!document.pointerLockElement && state === 'play' && !lockFail) pause(); });
document.addEventListener('pointerlockerror', () => { lockFail = true; });
const turn = (dx, dy) => { look.yaw -= dx; look.pitch = clamp(look.pitch - dy, -1.35, 1.35); };
addEventListener('mousemove', e => { if (state !== 'play' || touch) return; if (document.pointerLockElement) { turn(clamp(e.movementX, -200, 200) * .0023, clamp(e.movementY, -200, 200) * .0023); ptr.on = false; } else { ptr.on = true; ptr.x = e.clientX / innerWidth * 2 - 1; ptr.y = e.clientY / innerHeight * 2 - 1; } });
addEventListener('mouseout', e => { if (!e.relatedTarget) ptr.x = ptr.y = 0; });
$('c').addEventListener('mousedown', () => { if (state === 'play' && !touch) { if (!document.pointerLockElement) lock(); dash(); } });
let tid = null, tx = 0, ty = 0;
$('c').addEventListener('touchstart', e => { const p = e.changedTouches[0]; if (tid === null) { tid = p.identifier; tx = p.clientX; ty = p.clientY; } }, { passive: true });
$('c').addEventListener('touchmove', e => { for (const p of e.changedTouches) if (p.identifier === tid && state === 'play') { turn((p.clientX - tx) * .0055, (p.clientY - ty) * .0045); tx = p.clientX; ty = p.clientY; } }, { passive: true });
for (const k of ['touchend', 'touchcancel']) addEventListener(k, e => { for (const p of e.changedTouches) if (p.identifier === tid) { tid = null; Tilt.center(look.pitch); } });
$('tDash').addEventListener('pointerdown', dash);
function readPad() {
  let g; try { g = [...navigator.getGamepads()].find(Boolean); } catch {} if (!g) { pad.x = pad.y = pad.lx = pad.ly = pad.up = 0; return; }
  const dz = v => Math.abs(v) < .16 ? 0 : v; pad.lx = dz(g.axes[0]); pad.ly = dz(g.axes[1]); pad.x = dz(g.axes[2] || 0); pad.y = dz(g.axes[3] || 0);
  const b = i => g.buttons[i]?.value || 0, hit = i => { const d = b(i) > .5, h = d && !pad.was[i]; pad.was[i] = d; return h; }; pad.up = b(7) - b(6);
  const a = hit(0), s = hit(9); if (state === 'play') { if (a) dash(); if (s) pause(); } else if (a || s) { if (state === 'pause') play(false); else if (state === 'menu' || state === 'won' && winT > 1.5) play(true); }
}

// ---------- rules ----------
const fwd = (o = tmp) => o.set(-Math.sin(look.yaw) * Math.cos(look.pitch), Math.sin(look.pitch), -Math.cos(look.yaw) * Math.cos(look.pitch));
function dash() { if (state !== 'play' || dashC > 0 || dashT > 0) return; dashT = T.dashTime; dashC = T.dashCool; kick = Math.max(kick, .5); A.dash(); bubble(fwd(tmp2).multiplyScalar(2.5).add(pos), 14, 1.1, .2); }
function gotCoin(c, by = pos) { c.got = true; c.pop = .38; c.by = by; c.from = c.p.clone().sub(by); if (c.from.lengthSq() < .01) c.from.set(0, 1, 0); c.from.normalize(); coins++; combo = comboT > 0 ? combo + 1 : 1; comboT = 1.3; A.coin(combo - 1); if (dashT > 0 || nitro > 0) dashC = 0; bubble(c.p, 3, .4, .16); if (combo > 4) { $('combo').textContent = combo + ' in a row!'; $('combo').style.opacity = 1; } }
function hitPower(p) { p.back = 14; p.g.visible = false; bubble(p.base, 24, 1.4, .3); if (p.kind === 'nitro') { nitro = T.nitroTime; kick = 1; say('Nitro!', 1); A.nitro(); } else { magnet = T.magnetTime; say('Coin magnet!', 1); A.power(); } }
function finish() {
  $('wk').hidden = mode !== 'herd';
  if (mode === 'herd') {
    show('won'); winT = cheered = 0; A.win(); A.speed(0); const best = store.get('bestHerd', null), rec = !best || run < best, n = herd.found; if (rec) store.set('bestHerd', run);
    $('wt').textContent = 'Everyone is home safe!'; $('wkn').textContent = '6/6'; $('wc').textContent = `${coins}/${W.coins.length + W.clams.length * 10}`; $('ws').textContent = `${secrets}/3`; $('wm').textContent = clock(Math.round(run));
    $('wp').textContent = (rec && best ? 'New best time! ' : best && !rec ? `Your best time is ${clock(Math.round(best))}. ` : '') + (n ? `You rounded up ${n} little wanderer${n > 1 ? 's' : ''} along the way.` : 'Nobody got lost. What a shepherd!'); herd.hide(); return;
  }
  show('won'); winT = cheered = 0; A.win(); A.speed(0); const s = Math.round(run), med = easy ? -1 : T.medals.findIndex(m => run <= m), best = store.get('best', null);
  $('wt').textContent = med >= 0 ? ['Gold medal!', 'Silver medal!', 'Bronze medal!'][med] : 'You made it home!';
  $('wc').textContent = `${coins}/${W.coins.length + W.clams.length * 10}`; $('ws').textContent = `${secrets}/3`; $('wm').textContent = clock(s);
  const rec = !best || run < best; if (rec) store.set('best', run);
  $('wp').textContent = (rec && best ? 'New best time! ' : best && !rec ? `Your best time is ${clock(Math.round(best))}. ` : '') + (secrets < 3 ? 'There are still golden shells hiding in the grass.' : 'You found every golden shell!');
}
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function physics(dt) {
  run += dt;
  // steering
  if (ptr.on && !document.pointerLockElement) { const z = v => Math.sign(v) * Math.max(0, Math.abs(v) - .12) ** 1.3; turn(z(ptr.x) * 3.2 * dt, 0); look.pitch += (-ptr.y * 1.1 - look.pitch) * (1 - Math.exp(-5 * dt)); }
  // tilt: lean to turn, tip to dive or climb; a finger on the screen takes over while it's down
  if (tid === null && Tilt.active()) { const s = Tilt.steer(); turn(s.turn * 2.3 * dt, 0); look.pitch += (clamp(s.pitch, -1.2, 1.2) - look.pitch) * (1 - Math.exp(-9 * dt)); }
  turn(pad.x * 2.8 * dt, pad.y * 2 * dt); const key = (a, b) => (keys[a] || keys[b] ? 1 : 0);
  turn((key('ArrowRight') - key('ArrowLeft')) * 2 * dt, 0);
  const e = 1 - Math.exp(-28 * dt); look.sy += (look.yaw - look.sy) * e; look.sp += (look.pitch - look.sp) * e;
  let mz = key('KeyW', 'ArrowUp') - key('KeyS', 'ArrowDown') - pad.ly, mx = key('KeyD') - key('KeyA') + pad.lx, my = key('Space', 'KeyE') - key('KeyC', 'KeyQ') + pad.up;
  if (easy && mz > -.1) mz = 1; if (nitro > 0) mz = 1;
  const f = fwd(), want = V3().addScaledVector(f, mz).add(tmp2.set(Math.cos(look.yaw) * mx, my, -Math.sin(look.yaw) * mx)); if (want.length() > 1) want.normalize();
  dashT = Math.max(0, dashT - dt); nitro = Math.max(0, nitro - dt); magnet = Math.max(0, magnet - dt); if (dashT <= 0) dashC = Math.max(0, dashC - dt); bumpT = Math.max(0, bumpT - dt);
  let sp = T.swim; if (dashT > 0) { sp = T.dash; if (want.lengthSq() < .05) want.copy(f); want.normalize(); } if (nitro > 0) sp = Math.max(sp, T.nitro);
  want.multiplyScalar(sp); vel.lerp(want, 1 - Math.exp(-(dashT > 0 || nitro > 0 ? 9 : bumpT > 0 ? 1.2 : T.grip) * dt));
  const n = near(pos), q = path[n.i]; idx = n.i; far = Math.max(far, idx);
  // a friendly nudge back to the path: stronger in easy mode and with nitro
  const pull = mode === 'herd' ? 0 : easy ? .9 : nitro > 0 ? .7 : 0; if (pull) { tmp.copy(path[Math.min(N, idx + 12)]).sub(pos); tmp.multiplyScalar(pull * Math.min(1, n.d / 9) / (tmp.length() + 1) * 12 * dt); vel.add(tmp); }
  if (n.d > 34) vel.addScaledVector(tmp.copy(q).sub(pos).normalize(), (n.d - 34) * 4 * dt);
  pos.addScaledVector(vel, dt);
  // walls of the giant shell
  if (idx > TUBE.a && idx < TUBE.b) { const d = tmp.copy(pos).sub(path[idx]), tg = tangent(idx); d.addScaledVector(tg, -d.dot(tg)); const l = d.length(), R = tubeR(idx); d.divideScalar(l || 1); const push = l < R + .2 && l > R - 1.4 ? R - 1.4 - l : l >= R + .2 && l < R + 2 ? R + 2 - l : 0; if (push) { pos.addScaledVector(d, push); const v = vel.dot(d); if (v * push < 0) vel.addScaledVector(d, -v); } }
  for (const s of W.solids) { const r = s.r + 1; if (Math.abs(s.p.z - pos.z) < r && s.p.distanceToSquared(pos) < r * r) { tmp.copy(pos).sub(s.p); const l = tmp.length(); tmp.divideScalar(l); pos.addScaledVector(tmp, r - l); const v = vel.dot(tmp); if (v < 0) vel.addScaledVector(tmp, -v); } }
  const g = ground(pos.x, pos.z) + 1.3; if (pos.y < g) { pos.y = g; vel.y = Math.max(0, vel.y); } if (pos.y > SURF - 1.2) { pos.y = SURF - 1.2; vel.y = Math.min(0, vel.y); } if (pos.z > path[0].z - 2) { pos.z = path[0].z - 2; vel.z = Math.min(0, vel.z); }
  // coins
  for (const c of W.coins) { if (c.got) continue; const d = c.p.distanceTo(pos); if (magnet > 0 && d < T.magnetR || d < 4) c.p.lerp(pos, 1 - Math.exp(-((d < 4 ? 9 : 5) + vel.length() * .45) * dt)); if (d < 2.1) gotCoin(c); }
  comboT -= dt; if (comboT <= 0) $('combo').style.opacity = 0;
  for (const p of W.powers) { if (p.back > 0) { p.back -= dt; if (p.back <= 0) p.g.visible = true; } else if (p.g.position.distanceTo(pos) < 3.2) hitPower(p); }
  for (const s of W.secrets) if (!s.got && s.p.distanceTo(pos) < 3) { s.got = true; s.m.visible = false; secrets++; A.secret(); say(secrets === 3 ? 'All three golden shells!' : 'Golden shell!'); bubble(s.p, 30, 1, .3); }
  for (const c of W.clams) { const d = c.pos.distanceTo(pos); c.open += ((d < 17 ? 1 : 0) - c.open) * (1 - Math.exp(-4 * dt)); if (!c.taken && d < 4.2) { c.taken = true; coins += 10; A.power(); say('Pearl! +10 coins'); bubble(c.pos, 24, 1, .3); } }
  for (const j of W.jellies) { const d = tmp.copy(pos).sub(j.m.position); if (d.length() < 2.7 && bumpT <= 0) { d.normalize(); if (d.y > -.3) d.y = Math.max(d.y, .5); vel.copy(d.normalize().multiplyScalar(25)); bumpT = .45; j.sq = 1; dashC = 0; A.boing(); say('Boing!', .7); bubble(pos, 10, 1, .2); } }
  { const c = W.crab, d = tmp.copy(pos).sub(c.pos); if (d.length() < 4 && bumpT <= 0) { d.normalize(); d.y = Math.max(.4, d.y); vel.copy(d.normalize().multiplyScalar(22)); bumpT = .6; const lost = Math.min(3, coins); coins -= lost; A.bump(); say(lost ? `Crab! -${lost} coins` : 'Grumpy crab!', 1); } }
  // help if you turn the wrong way
  wrong = mode === 'swim' && fwd().dot(tangent(idx)) < -.3 && vel.length() > 5 ? wrong + dt : 0; if (wrong > 2.5) { say('Turn around!', 1.2); wrong = 0; }
  if (idx >= END && pos.distanceTo(path[END]) < 11 && !(mode === 'herd' && herd.blocked(run))) finish();
  A.speed(clamp((vel.length() - 8) / 32));
}

// ---------- things that move by themselves ----------
function animate(dt) {
  U.uTime.value = t; U.uPlayer.value.copy(state === 'menu' ? W.hero.position : pos); const eye = cam.position;
  let live = 0; W.coins.forEach(c => {
    if (c.pop > 0) { // just collected: it swings up over the fish's head, spins fast and shrinks away
      c.pop -= dt; const u = clamp(1 - c.pop / .38), k = Math.max(.001, 1 - u * u); tmp.copy(c.from).lerp(tmp2.set(0, 1, 0), Math.min(1, u * 1.6)).normalize().multiplyScalar(c.by === pos ? 1.9 : 1.5).add(c.by); M.compose(tmp, Q.setFromEuler(E.set(0, t * 16, 0)), tmp2.set(k, k, k)); W.coinMesh.setMatrixAt(live++, M); return;
    }
    if (c.got || Math.abs(c.p.z - eye.z) > 110 || state === 'menu' && eye.z - c.p.z < 26) return;
    tmp.copy(c.p); tmp.y += Math.sin(t * 2 + c.ph) * .18; const k = opt.first || state !== 'play' ? 1 : clamp((tmp.distanceTo(eye) - 2) / 2.5, .001, 1); /* never fills the screen */ M.compose(tmp, Q.setFromEuler(E.set(0, t * 2.2 + c.ph, 0)), tmp2.set(k, k, k)); W.coinMesh.setMatrixAt(live++, M);
  }); W.coinMesh.count = live; W.coinMesh.instanceMatrix.needsUpdate = true;
  for (const p of W.powers) { p.core.rotation.y = t * 1.8; p.g.position.y = p.base.y + Math.sin(t * 1.6 + p.base.z) * .35; p.g.scale.setScalar(1 + .04 * Math.sin(t * 4)); }
  for (const s of W.secrets) { s.m.rotation.y = t * 1.3; s.m.position.y = s.p.y + Math.sin(t * 1.5) * .3; }
  for (const c of W.clams) { c.hinge.rotation.x = .12 + c.open * .95; c.pearl.visible = !c.taken; }
  for (const j of W.jellies) { j.sq *= Math.exp(-4 * dt); j.m.position.y = j.base.y + Math.sin(t * .8 + j.ph) * 1.4; const k = j.sq * Math.cos(t * 26) * .4; j.m.scale.set(1 + k, 1 - k, 1 + k); }
  { const c = W.crab, o = Math.sin(t * .7) * 3.5; c.g.position.copy(c.home).addScaledVector(c.side, o); c.g.position.y = ground(c.g.position.x, c.g.position.z) + Math.abs(Math.sin(t * 9)) * .1; c.pos.copy(c.g.position); c.pos.y += 2; const d = tmp.copy(pos).sub(c.pos), near2 = clamp(1 - d.length() / 22); c.g.rotation.y += (Math.atan2(d.x, d.z) - c.g.rotation.y) * (1 - Math.exp(-4 * dt)); for (const k of c.claws) { k.up.rotation.x = -.15 - Math.abs(Math.sin(t * (2 + near2 * 9) + k.s)) * .5; k.c.position.y = 2.3 + near2 * 1.2 + Math.sin(t * 3 + k.s) * .15; } }
  for (const s of W.turtles) { const a = t * .16 * s.dir + s.ph, b = Math.sin(t * 1.5 + s.ph); s.g.position.set(s.c.x + Math.cos(a) * s.r, s.c.y + Math.sin(t * .4 + s.ph) * 1.5, s.c.z + Math.sin(a) * s.r * 1.4); s.g.rotation.set(Math.cos(t * .4 + s.ph) * .1, -a + (s.dir > 0 ? Math.PI : 0), s.dir * -.22, 'YXZ'); for (const f of s.fins) f.p.rotation.set(0, f.f ? f.s * b * .25 : 0, f.s * (f.f ? Math.sin(t * 1.5 + s.ph + .8) * .55 : b * .2)); }
  for (const s of W.schools) { if (Math.abs(s.c.z - eye.z) > 120) { s.m.visible = false; continue; } s.m.visible = true; const near3 = W.coins.filter(c => !c.got && Math.abs(c.p.z - s.c.z) < 20 && Math.abs(c.p.x - s.c.x) < 20); s.f.forEach((f, i) => { const a = f.a + t * s.sp * s.dir; tmp.set(s.c.x + Math.cos(a) * f.r, s.c.y + f.y + Math.sin(t * .9 + i) * .5, s.c.z + Math.sin(a) * f.r).add(f.push); const d = tmp2.copy(tmp).sub(pos), l = d.length(); if (l < 6 && state === 'play') f.push.addScaledVector(d, (6 - l) * 2.5 * dt / (l + .1)); f.push.multiplyScalar(Math.exp(-.8 * dt));
      if (herd.on) for (const o of herd.kids) if (o.m.visible) { const e = tmp2.copy(tmp).sub(o.p), q = e.length(); if (q < 2.4) { f.push.addScaledVector(e, (2.4 - q) * 6 * dt / (q + .01)); if (q < 1.5) tmp.addScaledVector(e, (1.5 - q) / (q + .01)); } }
      // swim around coins: start veering early, and never touch
      for (const c of near3) { const e = tmp2.copy(tmp).sub(c.p), q = e.length(), R = 1.5 + f.s * 1.3; if (q > R + 2) continue; e.y += e.y < 0 ? -.3 : .3; const m = e.length() + .01; f.push.addScaledVector(e, (R + 2 - q) * 4 * dt / m); if (q < R) { const k = (R - q) / m; f.push.addScaledVector(e, k); tmp.addScaledVector(e, k); } } tmp.y = Math.max(tmp.y, ground(tmp.x, tmp.z) + 1); (f.at ??= V3()).copy(tmp); const k = f.s * 1.1; M.compose(tmp, Q.setFromEuler(E.set(0, -a + (s.dir > 0 ? Math.PI : 0), 0)), tmp2.set(k, k, k)); s.m.setMatrixAt(i, M); }); s.m.instanceMatrix.needsUpdate = true; }
  for (let i = 0; i < BN; i++) { if (bp.a[i * 2 + 1] <= 0) continue; bp.a[i * 2 + 1] -= dt; const v = bp.v[i]; v.x *= 1 - dt * 2; v.z *= 1 - dt * 2; v.y += dt * 2; bp.p[i * 3] += v.x * dt; bp.p[i * 3 + 1] += v.y * dt; bp.p[i * 3 + 2] += v.z * dt; }
  bub.geometry.attributes.position.needsUpdate = bub.geometry.attributes.aInfo.needsUpdate = true;
  if (Math.random() < dt * 9) { const q = W.pipes[Math.random() * W.pipes.length | 0]; if (Math.abs(q.z - eye.z) < 45) bubble(q, 2, .25, .22, 3); }
  if (Math.random() < dt * 5) { const n = near(eye), q = path[Math.min(N, n.i + 18 + (Math.random() * 30 | 0))], x = q.x + rnd(-14, 14), z = q.z + rnd(-6, 6); bubble(tmp2.set(x, ground(x, z), z), 3, .4, .3, 4); }
}

// Everyone who can push plants around: you, fish, turtles, jellies, the crab
const trackers = new Map(); let wakeDt = 0;
function wake() {
  const d = Math.min(wakeDt, .1); wakeDt = 0; const f = tmp2.set(0, 0, -1).applyQuaternion(cam.quaternion), cx = cam.position.x + f.x * 24, cz = cam.position.z + f.z * 24, list = [];
  const add = (key, x, y, z, r, s) => { if (Math.abs(x - cx) > 46 || Math.abs(z - cz) > 46) return trackers.delete(key); let o = trackers.get(key); if (!o) trackers.set(key, o = { x, z, vx: 0, vz: 0 });
    if (d > 0) { const vx = (x - o.x) / d, vz = (z - o.z) / d, k = 1 - Math.exp(-12 * d); if (Math.hypot(vx, vz) > 90) o.vx = o.vz = 0; else { o.vx += (vx - o.vx) * k; o.vz += (vz - o.vz) * k; } o.x = x; o.z = z; }
    // aim slightly ahead, so leaves start to part just before you touch them
    list.push({ x: x + o.vx * .09, z: z + o.vz * .09, y, r, s, vx: o.vx, vz: o.vz, d: key === 'me' ? -1 : (x - cam.position.x) ** 2 + (z - cam.position.z) ** 2 }); };
  const me = state === 'play' || state === 'pause' ? pos : W.hero.position; add('me', me.x, me.y, me.z, opt.first ? 5.2 : 3.8, 1);
  for (const s of W.schools) if (s.m.visible) for (const q of s.f) if (q.at) add(q, q.at.x, q.at.y, q.at.z, 1.5 + q.s * 1.5, 1);
  for (const k of herd.kids) if (k.m.visible) add(k, k.p.x, k.p.y, k.p.z, 2.3, .9);
  for (const s of W.turtles) add(s, s.g.position.x, s.g.position.y, s.g.position.z, 6, .8);
  for (const j of W.jellies) add(j, j.m.position.x, j.m.position.y - 1, j.m.position.z, 2.8, .8);
  add(W.crab, W.crab.pos.x, W.crab.pos.y, W.crab.pos.z, 4, .8);
  // coins hold leaves aside too, so nothing grows through them
  for (const c of W.coins) if (!c.got && Math.abs(c.p.x - cx) < 44 && Math.abs(c.p.z - cz) < 44) list.push({ x: c.p.x, z: c.p.z, y: c.p.y, r: 3, s: 1, vx: 0, vz: 0, d: (c.p.x - cam.position.x) ** 2 + (c.p.z - cam.position.z) ** 2 });
  list.sort((a, b) => a.d - b.d);
  if (PHONE) { let n = 0; for (const m of list) if (n < 8 && m.r !== 3) U.uBlob.value[n++].set(m.x, m.y, m.z, m.d < 0 ? 1.5 : m.r * .55); while (n < 8) U.uBlob.value[n++].set(0, 0, 0, 0); } post.wake(d, cx, cz, list);
}

// Third person: how far back can the camera go before it meets a rock or the shell wall?
let camD = T.camDist, bank = 0, lastYaw = 0;
function room(from, dir, want) {
  for (let s = .6; s < want; s += .35) { tmp2.copy(from).addScaledVector(dir, s);
    for (const o of W.solids) { const r = o.r + .5; if (Math.abs(o.p.z - tmp2.z) < r && o.p.distanceToSquared(tmp2) < r * r) return Math.max(.9, s - .35); }
    const n = near(tmp2); if (n.i > TUBE.a && n.i < TUBE.b && Math.abs(n.d - tubeR(n.i)) < .8) return Math.max(.9, s - .35); }
  return want;
}
function chase(dt) {
  const back = V3(Math.sin(look.sy) * Math.cos(look.sp), -Math.sin(look.sp), Math.cos(look.sy) * Math.cos(look.sp)), from = V3(pos.x, pos.y + T.camUp * .6, pos.z);
  const want = room(from, back, T.camDist + (mode === 'herd' ? 1.8 : 0) + (opt.calm ? 0 : Math.min(vel.length(), 37) * .035)); camD += (want - camD) * (1 - Math.exp(-(want < camD ? 30 : 4) * dt));
  cam.position.copy(from).addScaledVector(back, camD); cam.position.y += T.camUp * .4;
  cam.position.y = Math.min(SURF - .9, Math.max(cam.position.y, ground(cam.position.x, cam.position.z) + .55)); cam.rotation.set(look.sp + T.camTilt, look.sy, 0, 'YXZ');
  // the fish leans into its turns
  const r = clamp((look.yaw - lastYaw) / Math.max(dt, .001) * .22, -.75, .75); lastYaw = look.yaw; if (dt > 0) bank += (r - bank) * (1 - Math.exp(-7 * dt));
  const h = W.hero; h.layers.set(0); h.position.copy(pos); h.position.y += opt.calm ? 0 : Math.sin(t * 2.2) * .05; h.rotation.set(look.sp, look.sy + bank * .6 + Math.sin(finPh * 1.1) * (opt.calm ? .05 : .13), bank, 'YXZ'); h.scale.setScalar(T.fishSize);
}

function camera(dt) {
  const sp = vel.length(); kick *= Math.exp(-2.2 * dt);
  if (state === 'play' || state === 'pause') {
    cam.position.copy(pos); cam.position.y += opt.calm ? 0 : Math.sin(t * 2) * .05; cam.rotation.set(look.sp, look.sy, 0, 'YXZ');
    const fast = nitro > 0 ? Math.min(1, nitro * 2.5) : dashT > 0 ? .45 : 0; fov += ((opt.calm ? T.fov : T.fov + fast * 26 + kick * 5) - fov) * (1 - Math.exp(-7 * dt));
    blur += ((opt.calm ? 0 : fast) - blur) * (1 - Math.exp(-8 * dt));
    heroWave = Math.max(0, heroWave - dt); rest(W.hero); if (heroWave) pose(W.hero, 1, 'wave', ease(1.5 - heroWave, 0, 1.5), t);
    finPh += dt * (3.5 + sp * .45); fins.visible = !!opt.first; W.hero.visible = true; if (!opt.first) chase(dt); else {
    // you can't see your own body, but you do see its shadow
    W.hero.layers.set(2); W.hero.position.copy(pos).addScaledVector(fwd(), -.6); W.hero.rotation.set(look.sp, look.sy, 0, 'YXZ'); W.hero.scale.setScalar(1); }
    for (const h of fins.children) { const s = h.userData.s, tuck = blur * .9; h.rotation.set(Math.sin(finPh) * .3 + .25 - tuck * .3, s * (.35 + Math.cos(finPh) * .28 + tuck * .5), s * (.32 - tuck * .8 + Math.sin(finPh + .5) * .12)); h.position.y = -.52 + Math.sin(finPh) * .03; }
    fins.scale.set(Math.min(1.5, Math.max(.45, cam.aspect * .6)) * Math.tan(fov * .00873) / .753, Math.tan(fov * .00873) / .753, 1);
  } else {
    fins.visible = false; W.hero.visible = true; W.hero.layers.set(0); blur = 0; fov = 62; const wide = cam.aspect > 1.1;
    if (state === 'won') {
      winT += dt; const c = path[END], tg = tangent(END), a = winT * 1.15; tmp2.set(-tg.z, 0, tg.x).normalize();
      const g = gestures(W.hero, winT, opt.calm), f = W.hero.position.copy(c).addScaledVector(tg, 7.4 - 6 * Math.exp(-winT * 5)); f.y += g.up + (wide ? -.2 : .3);
      for (const [at, fx] of [[.5, A.boing], [4.7, A.coin]]) if (fx && cheered < at && winT >= at) fx(6); if (cheered < 1.5 && winT >= 1.5) bubble(f, 26, 1.2, .28); cheered = winT;
      cam.position.copy(c).addScaledVector(tg, 14).add(tmp.set(0, 1, 0)); tmp.copy(c).addScaledVector(tmp2, wide ? 3.6 : 0); tmp.y -= wide ? 0 : 4; cam.lookAt(tmp);
      W.hero.rotation.set(g.spin + g.lift, Math.atan2(-tg.x, -tg.z) + .5 + Math.sin(a) * .08, g.roll, 'YXZ'); W.hero.scale.setScalar(1.35);
      if (Math.random() < dt * 14) bubble(f, 1, .6, .3, 3);
    } else {
      rest(W.hero); attract += dt * 2.5; if (attract > 300) attract = 60; const at = i => { const k = Math.floor(i); return path[k].clone().lerp(path[k + 1], i - k); };
      cam.position.copy(at(attract)); const d = tangent(attract | 0), ah = at(attract + 11); tmp2.set(-d.z, 0, d.x).normalize();
      W.hero.position.copy(ah).addScaledVector(tmp2, wide ? 2.3 : 0).add(tmp.set(0, (wide ? .2 : 1.3) + Math.sin(t * 1.3) * .35, 0)); W.hero.rotation.set(0, Math.atan2(-d.x, -d.z) - 2.2 + Math.sin(t * .7) * .25, Math.sin(t) * .06, 'YXZ'); W.hero.scale.setScalar(1.15);
      cam.lookAt(at(attract + 22).add(tmp.set(0, .8, 0)));
    }
  }
  U.uEye.value.copy(state === 'play' || state === 'pause' ? cam.position : U.uPlayer.value); cam.fov = opt.fisheye ? Math.min(126, fov + 42) : fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
}

function hud(dt) {
  msgT -= dt; if (msgT <= 0) $('msg').classList.remove('on'); $('coins').textContent = coins; $('shells').textContent = secrets + '/3'; $('time').textContent = clock(run);
  const p = clamp(((mode === 'herd' ? idx : far) - 8) / (END - 8)) * 100; $('tb').style.width = `calc(${p}% - 3px)`; $('ti').style.left = p + '%'; $('db').style.width = (1 - dashC / T.dashCool) * 100 + '%';
  const on = nitro > 0 ? ['Nitro', nitro / T.nitroTime, '#ff5a5f'] : magnet > 0 ? ['Coin magnet', magnet / T.magnetTime, '#5cc8ff'] : null; $('pow').hidden = !on; if (on) { $('pn').textContent = on[0]; $('pb').style.width = on[1] * 100 + '%'; $('pow').style.setProperty('--c', on[2]); }
  let tip = ''; for (const [s, m] of mode === 'herd' ? herdTips : tips) if (run >= s) tip = m; if (run < 5 && Tilt.active()) tip = 'Tilt left or right to turn. Tip forward to dive, back to climb.'; if (easy && !touch && run < 5) tip = 'Move the mouse to steer. You swim by yourself.'; $('tip').hidden = !tip || !!on; $('tip').textContent = tip;
}

function step(dt) {
  if (state !== 'pause') { t += dt; wakeDt += dt; let left = state === 'play' ? dt : 0; while (left > 1e-5 && state === 'play') { const h = Math.min(left, 1 / 90); physics(h); if (state === 'play') herd.update(h, idx); left -= h; } animate(dt); }
  camera(dt); if (state === 'play') { hud(dt); herd.hud(cam, idx, opt.fisheye); }
}
function draw() {
  wake(); W.lod(cam.position);
  if (PHONE) { // skip what the haze hides: small things sooner than big ones
    if (cam.far !== W.far) { cam.far = W.far; cam.updateProjectionMatrix(); }
    for (const m of W.bits) m.visible = m.boundingSphere.center.distanceTo(cam.position) - m.boundingSphere.radius < (m.userData.small ? W.far * .5 : W.far);
  }
  const inside = idx > TUBE.a + 6 && idx < TUBE.b - 6 && state !== 'menu' && near(pos).d < 9 ? .25 : 1; draw.s = (draw.s ?? 1) + (inside - (draw.s ?? 1)) * .06;
  post.rt = rtOn(); post.render(scene, cam, { keep: fins.visible || state !== 'play' && state !== 'pause' ? 3 : cam.position.distanceTo(pos) + 1, blur, lines: blur > .5 ? (blur - .5) * 1.1 : 0, shade: draw.s, sketch: opt.sketch, still: opt.calm, fisheye: opt.fisheye, back: tmp.copy(vel).multiplyScalar(.055) });
}
// ---------- frame counter ----------
// fps, the slowest recent moments, and how long the graphics card really needs per frame.
// (Browsers never go past the monitor's refresh rate, so GPU time shows the spare power.)
const timer = { ext: null, gl: null, wait: [], ms: 0, open: null };
function timeStart() { const { ext, gl, wait } = timer; if (!ext || !fpsOn()) return; while (wait.length && gl.getQueryParameter(wait[0], gl.QUERY_RESULT_AVAILABLE)) { const q = wait.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; timer.ms += (ms - timer.ms) * (timer.ms ? .1 : 1); } gl.deleteQuery(q); } if (wait.length < 5) gl.beginQuery(ext.TIME_ELAPSED_EXT, timer.open = gl.createQuery()); }
function timeEnd() { if (!timer.open) return; timer.gl.endQuery(timer.ext.TIME_ELAPSED_EXT); timer.wait.push(timer.open); timer.open = null; }
const frames = []; let fpsAt = 0;
const gpuName = () => (gpu.match(/(?:RTX|GTX|RX|Arc|Iris|UHD|Apple)[^,(/]*/i) || [''])[0].replace(/Direct3D.*|Laptop GPU.*/i, '').trim();
function count(now, raw) {
  if (raw > 0 && raw < 3) { frames.push(raw); if (frames.length > 600) frames.shift(); } if (!fpsOn() || now - fpsAt < 400) return; fpsAt = now;
  const last = (sec, a = []) => { let s = 0; for (let i = frames.length - 1; i >= 0 && s < sec; i--) { s += frames[i]; a.push(frames[i]); } return a; }, a = last(.5), b = last(4).sort((x, y) => y - x); if (!a.length) return;
  $('fn').textContent = Math.round(a.length / a.reduce((x, y) => x + y)) + ' fps';
  $('fd').textContent = [`low ${Math.round(1 / b[Math.floor(b.length * .01)])}`, timer.ms ? `GPU ${timer.ms.toFixed(1)} ms` : '', `${post.main.width}×${post.main.height}`, GFX[level] + (rtOn() && !opt.sketch ? ' + RT' : ''), gpuName()].filter(Boolean).join(' · ');
}
// Phones aim for 60 fps. Too slow for about a second: shorten the view and thin the grass,
// then draw fewer pixels. Smooth for a while: sharpen the picture once, and remember if that was too much.
let good = 0, sharp = true, warm = 0;
function pace(raw) {
  if (warm++ < 90 || raw > .3) return; // starting up, or a one-off hiccup
  if (raw > .0205) { slow += raw * (raw > .034 ? 2 : 1); good = 0; } else { slow = Math.max(0, slow - raw * .6); good += raw; }
  if (slow > 1.2) { slow = 0; if (scale > .85) { sharp = false; scale = .85; } else if (!W.trimmed) { W.trim(1); return; } else if (scale > .5) scale = Math.max(.5, scale * .84); else return; resize(); }
  else if (good > 5 && sharp && scale === .85 && !W.trimmed && state === 'play') { good = 0; scale = 1; resize(); }
}
// On Auto, drop the resolution a little if this computer struggles
let slow = 0, last = 0;
loop.at = 0; // while paused nothing moves, so a few pictures a second are plenty
function loop(now) {
  requestAnimationFrame(loop); const raw = (now - last) / 1000; last = now; const dt = Math.min(raw, .05); readPad(); step(dt); if (state !== 'pause' || now - loop.at > 120) { loop.at = now; timeStart(); draw(); timeEnd(); } count(now, raw);
  if (PHONE) { if (!document.hidden && raw < 3) pace(raw); return; }
  if (level === 0 && !document.hidden && raw < 3) { slow = raw > .024 ? slow + raw * (raw > .05 ? 3 : 1) : Math.max(0, slow - raw * .5); if (slow > 2 && scale > .5) { scale = Math.max(.5, scale * .82); slow = 0; if (scale < .7 && !post.lite) { post.lite = true; W.detail(0, true); } resize(); } }
}
// For automated checks and for tinkering from the console
window.littleFish = { pace, scene: () => scene, winT: () => winT, ground, get herd() { return herd; }, herdMode: () => { mode = 'herd'; play(true); }, count, quality: l => { opt.gfx = l; setOpt(); quality(); }, get post() { return post; }, cam: () => cam, wake, T, step, draw, keys, pos, vel, look, path, play, dash, near, tangent, reset, W: () => W, get s() { return { state, run, coins, secrets, idx, nitro, magnet, blur, END, LEN, scale }; }, warp(i) { pos.copy(path[i]); vel.set(0, 0, 0); const d = tangent(i); look.yaw = look.sy = Math.atan2(-d.x, -d.z); look.pitch = look.sp = Math.asin(d.y); } };
setTimeout(() => {
  try { init(); setOpt(); show('menu'); if (!location.search.includes('manual')) requestAnimationFrame(n => { last = n; loop(n); }); }
  catch (e) { console.error(e); $('lt').textContent = 'This game needs 3D graphics (WebGL 2), and they could not start here. Try an up-to-date Chrome or Edge.'; $('load').querySelector('h2').textContent = 'The sea would not load'; }
}, 60);
