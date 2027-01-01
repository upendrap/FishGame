// School run: guide six little fish from school to their own front doors.
// They swim around you, now and then one wanders off, and you go and fetch it.
import * as THREE from 'three';
import { SURF } from './shaders.js';
import { pose, ease } from './pose.js';
import { path, near, tangent, ground, tubeR, TUBE, clamp } from './world.js';

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), R = (a, b) => a + Math.random() * (b - a);
// Places around you: [right, up, ahead]. To the sides and in front, never between you and the camera.
const SLOTS = [[-2.4, .2, 1.5], [2.4, .2, 1.5], [-3.7, -.3, 0], [3.7, -.3, 0], [-1.9, 1.5, 3.6], [1.9, 1.5, 3.6]];
const WAVE = 1.7; // seconds spent waving at the door
const WHY = ['followed a bubble', 'saw something shiny', 'is chasing a shrimp', 'wanted to look at a flower', 'took a wrong turn', 'is playing hide and seek'];
const FISH = '<svg viewBox="0 0 36 26"><path d="M12 13L1 4v18z"/><ellipse cx="21" cy="13" rx="14" ry="10"/><circle cx="27" cy="10" r="3.500" fill="#fff"/><circle cx="28" cy="10" r="1.800" fill="#06345c"/></svg>';

export class Herd {
  constructor(g) { // g: what the game lends us
    this.g = g; this.a = V3(); this.b = V3(); this.on = false;
    const $ = id => document.getElementById(id); this.row = $('kids'); this.marks = $('marks');
    this.kids = g.W.homes.map((home, i) => {
      const chip = document.createElement('span'); chip.innerHTML = FISH + '<i></i>'; chip.style.setProperty('--k', home.color); this.row.append(chip);
      const tag = document.createElement('div'); tag.style.setProperty('--k', home.color); tag.innerHTML = '<b></b><i>➤</i>'; this.marks.append(tag);
      return { i, name: home.name, home, m: g.W.kids[i], p: V3(), v: V3(), yaw: 0, pitch: 0, ph: i * 1.7, st: 'home', calm: 0, t: 0, spot: V3(), chip, tag };
    });
    this.hide();
  }
  hide() { this.on = false; this.row.hidden = this.marks.hidden = true; for (const k of this.kids) k.m.visible = false; for (const h of this.g.W.homes) h.lights.visible = true; }
  start() {
    this.on = true; this.row.hidden = this.marks.hidden = false; this.next = 9; this.found = 0; this.told = 0; const d = this.g.W.school.front;
    for (const k of this.kids) { k.st = 'with'; k.calm = 4 + k.i * 2; k.t = 0; k.p.set(d.x + (k.i - 2.5) * 1.3, d.y + (k.i % 2) * .8, d.z + (k.i % 3) * .7); k.v.set(0, 0, 0); pose(k.m, 1, 'wave', 0); k.m.visible = true; k.home.lights.visible = false; }
  }
  get left() { return this.kids.filter(k => k.st !== 'home' && k.st !== 'homing').length; }
  get lost() { return this.kids.filter(k => k.st === 'lost'); }
  // keep a point out of sand, air, rocks and the shell wall
  safe(p, pad = .7) {
    p.y = clamp(p.y, ground(p.x, p.z) + pad, SURF - 1);
    for (const o of this.g.W.solids) { const r = o.r + pad; if (Math.abs(o.p.z - p.z) < r) { const d = p.distanceTo(o.p); if (d < r) p.addScaledVector(this.b.copy(p).sub(o.p).divideScalar(d || 1), r - d); } }
    const n = near(p); if (n.i > TUBE.a && n.i < TUBE.b) { const d = this.b.copy(p).sub(path[n.i]), t = tangent(n.i); d.addScaledVector(t, -d.dot(t)); const l = d.length(), w = tubeR(n.i); if (l < w + 1 && l > w - 1.3) p.addScaledVector(d, (w - 1.3 - l) / l); }
    return p;
  }
  wander(idx) {
    if (idx > TUBE.a - 30 && idx < TUBE.b + 8 || this.lost.length >= (this.g.easy() ? 1 : 2)) return false;
    const can = this.kids.filter(k => k.st === 'with' && k.calm <= 0 && Math.abs(k.home.i - idx) > 24); if (!can.length) return false;
    const k = can[Math.random() * can.length | 0];
    for (let n = 0; n < 40; n++) {
      const i = Math.round(clamp(idx + R(-8, 24), 14, 940)), q = path[i], t = tangent(i), s = Math.random() < .5 ? -1 : 1, d = R(8, 13), p = k.spot.set(q.x - t.z * s * d, 0, q.z + t.x * s * d); p.y = clamp(q.y + R(-4, 2), ground(p.x, p.z) + 2.5, SURF - 6);
      if (i > TUBE.a - 12 && i < TUBE.b + 12 || this.g.W.solids.some(o => o.p.distanceTo(p) < o.r + 4) || p.distanceTo(this.g.pos) < 9) continue;
      k.st = 'lost'; k.t = 0; this.g.A.bump(); this.g.say(`${k.name} ${WHY[Math.random() * WHY.length | 0]}!`, 2.4); return true;
    }
    return false;
  }
  update(dt, idx) {
    if (!this.on) return; const { pos, vel, look, W, A, say, bubble, gotCoin } = this.g, a = this.a, cy = Math.cos(look.sy), sy = Math.sin(look.sy); let slot = 0;
    this.next -= dt; if (this.next <= 0) this.next = this.wander(idx) ? R(9, 15) * (this.g.easy() ? 1.5 : 1) : 2;
    for (const k of this.kids) {
      if (k.st === 'home') continue; k.t += dt; k.calm -= dt; let fast = 48, scale = .46;
      if (k.st === 'with') {
        const [x, y, z] = SLOTS[slot++], w = .35; a.set(pos.x + cy * x - sy * z, pos.y + y + Math.sin(look.sp) * z + Math.sin(k.ph + this.g.time() * 1.7) * w, pos.z - sy * x - cy * z);
        this.safe(a); a.sub(k.p); if (a.length() > 70) { k.p.add(a); a.set(0, 0, 0); } a.multiplyScalar(3.4).add(vel);
        if (k.p.distanceTo(k.home.front) < 16 && pos.distanceTo(k.home.front) < 10.5) { k.st = 'homing'; k.t = 0; k.step = 0; say(`${k.name} is home!`, 2); A.secret(); }
      } else if (k.st === 'lost') {
        a.set(k.spot.x + Math.cos(k.t * .9) * 1.6, k.spot.y + Math.sin(k.t * 1.3) * .5, k.spot.z + Math.sin(k.t * .9) * 1.6); this.safe(a).sub(k.p).multiplyScalar(2); fast = 10;
        if (Math.random() < dt * 1.6) bubble(k.p, 1, .2, .22, 3);
        if (k.t > 1.2 && k.p.distanceTo(pos) < 4.6) { k.st = 'with'; k.t = 0; k.calm = 18; this.found++; say(`${k.name} is back!`, 1.5); A.power(); bubble(k.p, 14, .7, .2); }
      } else { // through the front door
        const go = k.step === 2; a.copy(go ? k.home.door : k.home.front).sub(k.p); const d = a.length(); if (!k.step && (d < 1.2 || k.t > 3)) { k.step = 1; k.w = 0; if (k.p.distanceTo(pos) < 18) this.g.waveBack(); }
        if (k.step === 1) { k.w += dt; pose(k.m, 1, 'wave', ease(k.w, .1, WAVE - .1), k.w); scale *= 1 + .35 * ease(k.w, 0, WAVE); a.y += 2 + Math.abs(Math.sin(k.w * 5.5)) * .5; /* above your fish, so you can see it */ if (k.w > WAVE) { k.step = 2; k.t = 0; } } // turn round and wave goodbye
        a.multiplyScalar(go ? 3 : 2.5); fast = 15; if (k.step !== 1 && a.length() < 4) a.setLength(4);
        if (go) scale *= clamp(d / 1.6, .05, 1); if (go && (d < .35 || k.t > 3)) { k.st = 'home'; k.m.visible = false; k.home.lights.visible = true; bubble(k.home.front, 22, 1, .25); if (!this.left && !this.kids.some(o => o.st === 'homing')) say('Everyone is home! Now swim home yourself.', 3.5); continue; }
      }
      if (a.length() > fast) a.setLength(fast); k.v.lerp(a, 1 - Math.exp(-6 * dt)); k.p.addScaledVector(k.v, dt);
      if (k.st !== 'homing') {
        this.push(k.p, pos, 1.55); for (const o of this.kids) if (o !== k && o.st !== 'home') this.push(k.p, o.p, 1.15);
        for (const j of W.jellies) this.push(k.p, j.m.position, 2.6); this.safe(k.p, .6);
        // little ones gather coins for you
        for (const c of W.coins) if (!c.got && Math.abs(c.p.z - k.p.z) < 2 && c.p.distanceTo(k.p) < 1.6) gotCoin(c, k.p);
      }
      const sp = Math.hypot(k.v.x, k.v.z); if (k.st === 'homing' && k.step === 1) { const c = this.g.eye, e = Math.atan2(k.p.x - c.x, k.p.z - c.z) - k.yaw - .25; k.yaw += Math.atan2(Math.sin(e), Math.cos(e)) * (1 - Math.exp(-9 * dt)); } else if (sp > .6) { const y = Math.atan2(-k.v.x, -k.v.z); let e = y - k.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); k.yaw += e * (1 - Math.exp(-8 * dt)); } else if (k.st === 'with') { const e = Math.atan2(Math.sin(look.sy - k.yaw), Math.cos(look.sy - k.yaw)); k.yaw += e * (1 - Math.exp(-3 * dt)); }
      k.pitch += (Math.atan2(k.v.y, sp + 4) - k.pitch) * (1 - Math.exp(-6 * dt)); k.m.position.copy(k.p); k.m.rotation.set(k.pitch, k.yaw + Math.sin(this.g.time() * 7 + k.ph) * .16, 0, 'YXZ'); k.m.scale.setScalar(scale);
    }
  }
  push(p, q, r) { const d = this.b.copy(p).sub(q), l = d.length(); if (l < r) { if (l < .01) d.set(0, 1, 0); p.addScaledVector(d.normalize(), r - l); } }
  // At the finish line: is anyone still out there?
  blocked(now) { if (!this.on || !this.left) return false; if (now > this.told) { this.told = now + 4; const n = this.kids.filter(k => k.st === 'with' || k.st === 'lost'); this.g.say(n.length === 1 ? `${n[0].name} isn't home yet!` : `${n.length} little ones aren't home yet!`, 2.5); } return true; }
  // Name tags: lost ones always, homes when they matter. Off-screen ones slide along the edge with an arrow.
  hud(cam, idx, fisheye) {
    if (!this.on) return; const next = this.kids.filter(k => k.st === 'with').sort((p, q) => Math.abs(p.home.i - idx) - Math.abs(q.home.i - idx))[0], w = innerWidth, h = innerHeight, asp = w / h, T = 1 / cam.projectionMatrix.elements[5], a = this.a;
    for (const k of this.kids) {
      k.chip.className = k.st; k.chip.lastChild.textContent = k.st === 'lost' ? '?' : k.st === 'home' || k.st === 'homing' ? '✓' : ''; k.chip.title = k.name;
      const lost = k.st === 'lost', show = lost || k === next && k.home.i < idx + 75; k.tag.hidden = !show; if (!show) continue;
      a.copy(lost ? k.p : k.home.top); a.y += lost ? 1.1 : 0; const far = a.distanceTo(cam.position); a.applyMatrix4(cam.matrixWorldInverse);
      let x = a.x, y = a.y, off = a.z > -.3; if (!off) { x /= -a.z * T; y /= -a.z * T; if (fisheye) { const s = Math.hypot(x, y) || 1, C = Math.hypot(asp, 1), q = C * Math.atan(s * T) / Math.atan(C * T) / s; x *= q; y *= q; } } else { const l = Math.hypot(x, y) || 1; x *= 9 / l; y *= 9 / l; }
      let X = (x / asp * .5 + .5) * w, Y = (.5 - y * .5) * h; const mx = 78, mt = w < 720 ? 210 : 128, mb = 96; off ||= X < mx || X > w - mx || Y < mt || Y > h - mb; const dir = Math.atan2(Y - h / 2, X - w / 2);
      X = clamp(X, mx, w - mx); Y = clamp(Y, mt, h - mb); k.tag.className = (lost ? 'lost' : 'house') + (off ? ' off' : ''); k.tag.firstChild.textContent = lost ? `${k.name}?` : `${k.name}'s home`;
      k.tag.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px) translate(-50%,-100%)`; k.tag.style.opacity = lost ? 1 : clamp(1.5 - far / 75, .45, 1); k.tag.lastChild.style.transform = `rotate(${dir}rad)`;
    }
  }
}
