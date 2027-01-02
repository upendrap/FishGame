// Builds everything you can see: the swim path, seabed, seagrass, coral, shells and creatures.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from './vendor/BufferGeometryUtils.js';
import { mat, portalMat, surfaceMat, domeMat, SURF, PHONE, U } from './shaders.js';

// ---------- small helpers ----------
let seed = 7;
export const rnd = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };
const pick = a => a[Math.floor(rnd(a.length))];
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const mix = (a, b, t) => a + (b - a) * t;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const C = h => new THREE.Color(h);

function noise(x, z) {
  const h = (i, j) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); };
  const i = Math.floor(x), j = Math.floor(z), f = x - i, g = z - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return mix(mix(h(i, j), h(i + 1, j), u), mix(h(i, j + 1), h(i + 1, j + 1), u), v);
}
const pc = (full, light) => PHONE ? light : full; // how finely to build a shape on computers and on phones
// Paint a geometry; col is a colour or a function (x,y,z) => colour
function paint(g, col) {
  const p = g.attributes.position, a = new Float32Array(p.count * 3), c0 = typeof col === 'function' ? null : C(col);
  for (let i = 0; i < p.count; i++) { const c = c0 || col(p.getX(i), p.getY(i), p.getZ(i)); a.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
function join(list) {
  return mergeGeometries(list.map(g => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; }));
}
function warp(g, fn) { const p = g.attributes.position, v = V3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; }
// Grid surface from a function (u,v) => Vector3
function surf(fn, nu, nv) {
  const pos = [], idx = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const p = fn(i / nu, j / nv); pos.push(p.x, p.y, p.z); }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = i * (nv + 1) + j, b = a + nv + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const ball = (r, col, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, seg = 16) => paint(new THREE.SphereGeometry(r, seg, Math.ceil(seg * .7)).scale(sx, sy, sz).translate(x, y, z), col);

// ---------- the swim path ----------
const K = 1.3;
const PTS = [[0, 9, 14], [0, 9, 0], [0, 8, -30], [10, 7, -60], [20, 10, -90], [8, 14, -120], [-14, 10, -145], [-26, 9, -172], [-22, 11, -200], [-4, 15, -222], [14, 18, -245], [10, 15, -272], [-6, 11, -300], [-14, 9, -330], [3, 9, -360], [16, 13, -390], [5, 11, -425], [0, 11, -460], [0, 11, -500]];
const curve = new THREE.CatmullRomCurve3(PTS.map(p => V3(p[0] * K, p[1], p[2] * K)), false, 'centripetal');
export const N = 1000;
export const path = curve.getSpacedPoints(N);
export const LEN = curve.getLength();
export const END = Math.round(N * .955);
const zTop = path[0].z, zBot = path[N].z, bins = [];
{ let i = 0; for (let b = 0; b <= 800; b++) { const z = zTop + (zBot - zTop) * b / 800; while (i < N && path[i].z > z) i++; bins.push(i); } }
// Closest path sample to a point
export function near(p, flat) {
  const c = bins[clamp(Math.round((p.z - zTop) / (zBot - zTop) * 800), 0, 800)]; let best = 1e9, bi = c;
  for (let i = Math.max(0, c - 42); i <= Math.min(N, c + 42); i += 3) { const q = path[i], d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2 + (flat ? 0 : (q.y - p.y) ** 2); if (d < best) { best = d; bi = i; } }
  return { i: bi, d: Math.sqrt(best) };
}
export const tangent = i => path[Math.min(N, i + 4)].clone().sub(path[Math.max(0, i - 4)]).normalize();

// Giant swim-through shell covers this part of the path
const inv = z => near(V3(0, 0, z * K), true).i;
export const TUBE = { a: inv(-196), b: inv(-262) };
export const tubeR = i => { const t = (i - TUBE.a) / (TUBE.b - TUBE.a); return 7.6 + 5 * Math.pow(1 - clamp(t / .13), 2) + 4 * Math.pow(1 - clamp((1 - t) / .13), 2); };

export function ground(x, z) {
  const n = near({ x, y: 0, z }, true), d = n.d, py = path[n.i].y;
  let h = noise(x * .035, z * .035) * 5 + noise(x * .11 + 9, z * .11) * 1.5;
  h = Math.min(h, mix(py - 3.7, 9, sstep(5, 20, d)));
  h += sstep(26, 62, d) * 20;
  const m = sstep(-18, 0, n.i - TUBE.a) * sstep(18, 0, n.i - TUBE.b);
  if (m > 0) h = mix(h, Math.max(h * .6, (py - 6.1) * sstep(24, 7, d)), m), h = d < 11 ? Math.min(h, py - 5.8) : h;
  return h;
}

// ---------- characters ----------
// A cartoon fish, nose pointing to -z
export function fishGeo(body, belly, fin, stripes, lod = 1, bag) { // lod < 1 makes a lighter fish for the schools
  const A = C(body), B = C(belly), S = C(stripes || body), F = C(fin), hi = lod === 1, q = n => Math.max(4, Math.round(n * lod)), eye = hi ? 20 : 8;
  const H = u => .80 * Math.pow(Math.sin(Math.PI * Math.pow(u, .74)), .68) * (1 - .1 * u) + .15 * sstep(.6, 1, u), D = u => .55 * Math.pow(Math.sin(Math.PI * Math.pow(u, .62)), .6) * (1 - .35 * u) + .05 * sstep(.6, 1, u);
  const g = surf((u, v) => { const a = v * 6.28318, c = Math.cos(a), s = Math.sin(a); return V3(D(u) * Math.sign(c) * Math.pow(Math.abs(c), .9), H(u) * s * (s > 0 ? 1 : .95) + .03 * Math.sin(u * 3), -1.16 + u * 2.3); }, q(60), q(40));
  paint(g, (x, y, z) => { const e = z + .12 * Math.sin(y * 3.5), m = stripes ? Math.max(sstep(.17, .13, Math.abs(e + .3)), sstep(.14, .10, Math.abs(e - .48))) : 0; return A.clone().lerp(B, sstep(.05, -.6, y)).multiplyScalar(1 - .35 * sstep(.3, .8, y)).lerp(S, m); });
  // thin rippled membranes instead of solid fins
  const mem = (root, tip, sweep, nr) => paint(surf((u, v) => { const r = V3(...root(v)), t = V3(...tip(v)), k = hi ? Math.sin(v * nr * 6.28) * .022 * u : 0; const p = r.lerp(t, u * (1 - .05 * Math.abs(Math.sin(v * nr * 3.14)) * u)); p.x += k + Math.sin(u * 2.2 + v * 4) * sweep * u; return p; }, q(8), q(nr * 6)), F), list = [g];
  const back = v => bag ? .74 + v * .26 : v; // the back fin makes room for a schoolbag
  const fins = [mem(v => [0, (v - .5) * .3, 1.02], v => { const a = (v - .5) * 2.5; return [0, Math.sin(a) * .95, 1.25 + Math.cos(a * 1.1) * .62 - .22 * Math.cos(a * 3)]; }, .06, 7),
    mem(v => [0, .66 - .42 * back(v) ** 2, -.45 + back(v) * 1.25], v => [0, 1.12 + .2 * Math.sin(back(v) * 5) - .55 * back(v) ** 2, -.25 + back(v) * 1.55], .05, 8),
    mem(v => [0, -.62 + .25 * v, .15 + v * .65], v => [0, -1.12 + .25 * v, .4 + v * .85], .04, 5)];
  const tag = (g, n) => { g.userData.part = n; return g; };
  for (const s of [-1, 1]) {
    fins.push(tag(mem(v => [s * .47, -.12 - v * .22, -.08 + v * .05], v => { const a = -.5 + v * 1.9; return [s * (.72 + .42 * Math.cos(a - .4)), -.1 - Math.sin(a) * .5, .25 + .45 * Math.cos(a)]; }, s * .05, 6), s < 0 ? 1 : 2), mem(v => [s * .2, -.66, -.1 + v * .2], v => [s * .34, -1.15 + v * .12, .1 + v * .4], s * .03, 3));
    const ex = s * .36, ey = .2, ez = -.72;
    list.push(ball(.235, '#fbf8ee', ex, ey, ez, 1, 1.08, 1, eye), ball(.165, '#2f8f9d', ex + s * .066, ey + .005, ez - .062, 1, 1.05, 1, eye), ball(.118, '#04070d', ex + s * .108, ey + .008, ez - .1, 1, 1.05, 1, eye), ball(.042, '#ffffff', ex + s * .155, ey + .085, ez - .2, 1, 1, 1, 8)); if (hi && s > 0) for (const e of list.slice(-4)) tag(e, 3);
    if (hi) { const lid = new THREE.SphereGeometry(.258, 24, 12, 0, 6.2832, 0, .6).translate(ex, ey + .012, ez); list.push(tag(paint(lid, A.clone().multiplyScalar(.85)), s > 0 ? 3 : 0)); }
  }
  if (hi) { // hidden until needed: a closed eyelid with a smile line, and a fist with its thumb up
    const on = (a, r) => V3(.36 + Math.sin(a) * r * .99, .2 + .1 * Math.cos((a - .5) * 1.9) - .06, -.72 - Math.cos(a) * r), line = new THREE.CatmullRomCurve3([-.35, -.1, .2, .5, .8, 1.1, 1.35].map(a => on(a, .272)));
    list.push(tag(ball(.268, A.clone().multiplyScalar(.93), .36, .2, -.72, 1, 1.02, 1, 22), 4), tag(paint(new THREE.TubeGeometry(line, 24, .026, 6), '#3a130a'), 4));
    const hand = C(fin), pale = hand.clone().lerp(C('#fff3d8'), .35); list.push(tag(ball(.2, hand, 1, -.1, -.66, .95, 1, .85, 18), 5), tag(paint(new THREE.CapsuleGeometry(.082, .2, 6, 14).rotateZ(.12).translate(.95, .18, -.68), pale), 5));
    for (const y of [.03, -.06, -.15, -.235]) list.push(tag(paint(new THREE.CapsuleGeometry(.056, .15, 4, 10).rotateZ(1.57).translate(.97, y, -.8), pale), 5));
  }
  const P = C(fin).multiplyScalar(.55), E = C('#fff3d8'); for (const f of fins) { const n = f.attributes.position.count, nv = f.index ? Math.round(n / (q(8) + 1)) : 1, c = f.attributes.color; for (let i = 0; i < n; i++) { const u = Math.floor(i / nv) / q(8), k = P.clone().lerp(F, sstep(0, .5, u)).lerp(E, sstep(.86, 1, u) * .8); c.setXYZ(i, k.r, k.g, k.b); } list.push(f); }
  if (hi) { // a smile that sits on the skin
    const skin = (x, y) => { let u = .002; while (u < .5 && (x / D(u)) ** 2 + (y / H(u)) ** 2 > 1) u += .001; return V3(x, y + .03 * Math.sin(u * 3), -1.168 + u * 2.3); };
    list.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([-1, -.75, -.5, -.25, 0, .25, .5, .75, 1].map(k => skin(k * .3, -.3 + k * k * .13))), 32, .024, 6), '#6b2412'));
  }
  if (bag) { // a schoolbag on its back: pocket facing backwards, a strap round the tummy, a pencil and a lucky charm
    const main = C(bag), dark = main.clone().multiplyScalar(.62), pale = main.clone().lerp(C('#fff6e0'), .45), put = (g, c) => list.push(tag(paint(g, c), 6));
    const pad = (w, h, d, x, y, z, k = .5) => warp(new THREE.SphereGeometry(1, 20, 14), v => { for (const a of ['x', 'y', 'z']) v[a] = Math.sign(v[a]) * Math.pow(Math.abs(v[a]), k); v.set(x + v.x * w, y + v.y * h, z + v.z * d); });
    put(pad(.37, .42, .29, 0, .98, .12), main); put(pad(.39, .17, .32, 0, 1.28, .13), dark); put(pad(.27, .17, .10, 0, .84, .42), pale); put(pad(.28, .045, .11, 0, .985, .43), dark);
    put(pad(.055, .10, .03, 0, 1.13, .445), '#ffe28a'); put(new THREE.TorusGeometry(.12, .032, 6, 14, Math.PI).translate(0, 1.43, .05), dark);
    put(new THREE.CylinderGeometry(.04, .04, .42, 7).rotateX(-.15).translate(.2, 1.5, .0), '#ffc53a'); put(new THREE.ConeGeometry(.04, .1, 7).rotateX(-.15).translate(.2, 1.755, -.04), '#3a2a22'); put(new THREE.SphereGeometry(.075, 10, 8).translate(-.36, .78, .43), stripes || '#ffffff');
    put(surf((u, v) => { const a = v * 6.28318, k = (-.30 + u * .13 + 1.16) / 2.3, e = 1.03 + .035 * Math.sin(u * Math.PI); return V3(D(k) * e * Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), .9), H(k) * e * Math.sin(a) * (Math.sin(a) > 0 ? 1 : .95) + .03 * Math.sin(k * 3), -.30 + u * .13); }, 4, 36), dark);
  }
  const g2 = join(list), part = new Float32Array(g2.attributes.position.count); let o = 0; for (const f of list) { const n = f.index ? f.index.count : f.attributes.position.count; part.fill(f.userData.part || 0, o, o += n); }
  g2.setAttribute('aPart', new THREE.BufferAttribute(part, 1)); return g2;
}
// The player's own paddling fins, seen at the edges of the view
export function finGeo() {
  const g = surf((u, v) => {
    const a = (v - .5) * 1.7, r = u * (1 + .07 * Math.cos(v * Math.PI * 12)) * (1 - .18 * Math.abs(v - .4));
    return V3(Math.cos(a) * r, Math.sin(a) * r * .9, Math.sin(u * 2.5) * .12 + .025 * Math.cos(v * Math.PI * 12) * u);
  }, 12, 48);
  const o = C('#ff7a1a'), t = C('#ffd166'), w = C('#fff3dd');
  return paint(g, (x, y) => { const r = Math.hypot(x, y); return r > .86 ? w : o.clone().lerp(t, r * .8); });
}
// Spiral seashell
function spiral(turns, r0, tube, h, ca, cb, k0 = 1) { // k0 < 1: fewer triangles
  const A = C(ca), B = C(cb);
  const g = surf((u, v) => { const a = u * turns * 6.2832, k = Math.pow(1 - u * .97, 1.25), R = r0 * k, t = tube * k * (1 + .06 * Math.cos(u * turns * 50)), b = v * 6.2832; const rr = R + Math.cos(b) * t; return V3(Math.cos(a) * rr, h * (1 - Math.pow(1 - u, 1.35)) + Math.sin(b) * t * 1.15, Math.sin(a) * rr); }, Math.round(turns * 34 * k0), Math.round(14 * k0));
  return paint(g, (x, y, z) => { const s = .5 + .5 * Math.sin(Math.atan2(z, x) * 6 + y * 5 / tube * .4); return A.clone().lerp(B, s > .55 ? 1 : 0.1); });
}
function scallop(ca, cb, k0 = 1) {
  const A = C(ca), B = C(cb);
  const g = surf((u, v) => { const a = (u - .5) * 2.75, rib = Math.cos(u * 22 * Math.PI), r = v * (1 + .035 * rib * v); return V3(Math.sin(a) * r * 1.05, Math.sin(v * 2.75) * .34 + rib * .035 * v, -Math.cos(a) * r); }, Math.round(110 * k0), Math.round(14 * k0));
  return paint(g, (x, y, z) => { const r = Math.hypot(x, z); return A.clone().lerp(B, .5 + .5 * Math.sin(r * 19)); });
}
function starShape(r, k, n = 5) { const s = new THREE.Shape(); for (let i = 0; i <= n * 2; i++) { const a = i * Math.PI / n + Math.PI / 2, q = i % 2 ? r * k : r; s[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } return s; }

// ---------- build ----------
export function build(scene) {
  const W = { solids: [], jellies: [], clams: [], secrets: [], powers: [], schools: [], tick: [] };
  const add = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); scene.add(o); return o; };
  const solid = mat({ spec: .15, bump: .55, rim: .15, soft: .75 }), glossy = mat({ double: 1, spec: .7, rim: .35, bump: .12 });
  const noShadow = o => (o.layers.set(1), o); // drawn, but casts no sun shadow

  const dome = add(new THREE.SphereGeometry(1, 48, 32), domeMat()); noShadow(dome).frustumCulled = false; dome.renderOrder = -10;
  W.bits = []; W.trim = null;
  noShadow(add(new THREE.PlaneGeometry(700, 1000).rotateX(Math.PI / 2), surfaceMat(), 0, SURF, zBot / 2));

  // seabed
  {
    const g = new THREE.PlaneGeometry(190, 800, pc(130, 86), pc(420, 300)).rotateX(-Math.PI / 2).translate(0, 0, zBot / 2);
    warp(g, v => { v.y = ground(v.x, v.z); });
    const a = C('#dcb27e'), b = C('#c08a5e'), c = C('#74875a');
    paint(g, (x, y, z) => a.clone().lerp(b, noise(x * .06, z * .06)).lerp(c, sstep(14, 30, y) * .7));
    // cut into strips that share the same points, so sand behind you or out of sight is skipped
    const sand = mat({ SAND: 1, rim: .05 }), ix = g.index.array, row = pc(130, 86) * 6, rows = pc(420, 300), step = rows / 20;
    for (let r = 0; r < rows; r += step) {
      const s = new THREE.BufferGeometry(); for (const k of Object.keys(g.attributes)) s.setAttribute(k, g.attributes[k]);
      s.setIndex(new THREE.BufferAttribute(ix.slice(r * row, (r + step) * row), 1)); const z0 = zBot / 2 - 400 + r / rows * 800, z1 = z0 + step / rows * 800;
      s.boundingBox = new THREE.Box3(V3(-95, -60, z0), V3(95, 60, z1)); s.boundingSphere = s.boundingBox.getBoundingSphere(new THREE.Sphere()); noShadow(add(s, sand)).matrixAutoUpdate = false;
    }
  }

  // Scatter an instanced thing around the sea, in strips so unseen ones are skipped
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
  // the school and six homes are placed first, so nothing grows through them
  W.clear = []; const plot = (i, side, d, r) => { const t = tangent(i), q = path[i], p = V3(q.x - t.z * side * d, 0, q.z + t.x * side * d); p.y = ground(p.x, p.z) + .5; W.clear.push({ x: p.x, z: p.z, r }, { x: (p.x + q.x) / 2, z: (p.z + q.z) / 2, r: r * .55 }); return { p, ry: Math.atan2(q.x - p.x, q.z - p.z) }; };
  W.school = plot(44, -1, 12.5, 9); { // faces the spot where you start, with an open yard in between
    const o = path[11], p = W.school.p; W.school.ry = Math.atan2(o.x - p.x, o.z - p.z); for (let k = 0; k <= 4; k++) W.clear.push({ x: mix(o.x, p.x, k / 5), z: mix(o.z, p.z, k / 5), r: 5 + k * .6 }); }
  W.homes = [['Pip', '#ffd23f', 140, -1, '#2f6fe8'], ['Ruby', '#ff5a6e', 330, 1, '#16b3a3'], ['Bubbles', '#4aa8ff', 400, -1, '#ff8a2a'], ['Finn', '#58d26a', 608, 1, '#d6489a'], ['Violet', '#a970ff', 772, -1, '#ffc21f'], ['Dot', '#ff8fd0', 895, 1, '#3aa655']].map(([name, color, i, side, bag]) => ({ name, color, i, bag, ...plot(i, side, 11, 5.5) }));
  const built = p => W.clear.some(c => Math.hypot(p.x - c.x, p.z - c.z) < c.r + (p.s?.x || 0));
  function scatter(geo, material, list, strip = 45) {
    if (PHONE) strip = 30;
    list = list.filter(p => !built(p));
    geo = geo.index ? geo : mergeVertices(geo);
    const by = {}, made = []; for (const p of list) (by[Math.floor(p.z / strip)] ??= []).push(p);
    for (const l of Object.values(by)) {
      const m = new THREE.InstancedMesh(geo, material, l.length);
      l.forEach((p, i) => { const s = p.s; m.setMatrixAt(i, M.compose(V3(p.x, p.y, p.z), Q.setFromEuler(E.set(p.rx || 0, p.ry || 0, p.rz || 0)), typeof s === 'number' ? V3(s, s, s) : s)); m.setColorAt(i, p.c || C('#fff')); });
      m.matrixAutoUpdate = false; if (!material.transparent) m.layers.enable(3); // layer 3: drawn in the depth-only pass too
      m.computeBoundingSphere(); m.boundingSphere.radius += PHONE ? material.defines.GRASS ? 18 : 6 : 26; scene.add(m);
      if (PHONE) { geo.boundingSphere ?? geo.computeBoundingSphere(); m.userData.small = !material.defines.GRASS && geo.boundingSphere.radius < 2.7; W.bits.push(m); } made.push(m);
    }
    return made;
  }
  const spot = (min, max) => { for (;;) { const i = Math.floor(rnd(N)), t = tangent(i), side = rnd() < .5 ? -1 : 1, d = rnd(min, max), q = path[i]; const x = q.x + -t.z * side * d, z = q.z + t.x * side * d, n = near({ x, y: 0, z }, true); if (n.d >= min * .95) return { x, z, d: n.d, i: n.i }; } };
  // stretches of open coral reef between the jungle
  const ZONES = [[105, 185], [300, 350], [570, 650], [790, 890], [925, 1000]];
  const reef = i => Math.max(...ZONES.map(([a, b]) => sstep(a - 14, a + 10, i) * sstep(b + 14, b - 10, i)));
  const reefSpot = (a, b) => { for (let k = 0; k < 400; k++) { const p = spot(a, b); if (reef(p.i) > .5) return p; } return spot(a, b); };
  const atGate = p => Math.abs(p.i - END) < 24 && p.d < 15; // keep the finish clear
  const inTube = (i, pad = 0) => i > TUBE.a - pad && i < TUBE.b + pad;

  // seagrass
  {
    const leaf = (a, b) => { const g = paint(surf((u, v) => V3((v - .5) * 2 * (.72 + .28 * sstep(0, .25, u)) * Math.sqrt(1 - Math.pow(u, 9) * .97), u, 0), a, b), '#ffffff'); return g.index ? g : mergeVertices(g); }, g = leaf(pc(12, 8), 2);
    const cols = ['#2f7d3a', '#3f8f35', '#5c9a36', '#1f6b45', '#338048', '#6da53c'].map(C), odd = ['#7a4f5e', '#3f7a5c', '#7d9440'].map(C);
    const list = [];
    for (let k = 0; k < 5400; k++) {
      const p = k < 1500 ? spot(3.6, 11) : spot(6, 50); if (inTube(p.i, 6) && p.d < 13) continue; if (atGate(p)) continue;
      if (p.d < 28 && rnd() < reef(p.i) * .93) continue;
      const patch = noise(p.x * .055 + 40, p.z * .055); if (patch < .3 && p.d < 40 && p.d > 7) continue;
      // tall leaves tower over the trail, with low tufts between them
      const low = rnd() < (p.d < 7 ? .5 : .15), tall = low ? rnd(1.8, 5) : mix(25, 38, patch) * mix(.85, 1.15, rnd()), col = pick(noise(p.x * .09, p.z * .09 + 7) > .8 ? odd : cols);
      const q = path[p.i], home = Math.atan2(q.x - p.x, q.z - p.z), n = low ? 6 : 4 + Math.floor(rnd(3));
      for (let j = 0; j < n; j++) {
        const x = p.x + rnd(-.45, .45), z = p.z + rnd(-.45, .45), y = ground(x, z) - .2, over = !low && p.d < 12 && rnd() < .42, h = Math.min(tall * rnd(.6, 1.12), (SURF - 3 - y) * 1.05);
        list.push({ x, y, z, s: V3(low ? rnd(.16, .28) : rnd(.46, .8), h, over ? rnd(.35, .62) : rnd(.12, .6)), ry: over ? home + rnd(-.5, .5) : rnd(6.28), c: col.clone().multiplyScalar(rnd(.75, 1.2)) });
      }
    }
    const gm = mat({ GRASS: 1, double: 1, trans: .7, rim: .05, spec: .12 });
    W.grass = scatter(g, gm, list.sort(() => rnd() - .5), 40);
    for (const m of W.grass) m.count = Math.ceil(m.count * .76); // wide leaves need fewer of them, and the gaps let sunlight in
    // Ultra and Max: smoother leaves, a deeper jungle behind the trail and a carpet of
    // short grass. The trail itself stays as open as before, so you can still see ahead.
    if (PHONE) { // 0 = normal, 1 = when the phone can't keep up: thinner grass and a shorter view
      const all = W.grass.map(m => m.count); W.trim = k => { W.trimmed = k; U.uFog.value = k ? .0244 : .0181; W.far = k ? 78 : 105; W.grass.forEach((m, i) => { m.count = Math.ceil(all[i] * (k ? .34 : .55)); }); }; }
    const full = W.grass.map(m => m.count), geos = [g]; let more = null, fine = null;
    // Leaves far away and leaves in the shadow map need fewer joints. Distance along the trail decides.
    const all = () => more ? [...W.grass, ...more] : W.grass, light = PHONE ? leaf(5, 2) : g, strip = PHONE ? 30 : 40; let lv = 0;
    W.lod = p => { for (const m of all()) { const d = Math.abs(m.boundingSphere.center.z - p.z) - strip / 2; m.userData.lod = m.geometry = d < 12 ? geos[lv] : d < 45 && lv ? geos[lv - 1] : light; } };
    W.cast = on => { for (const m of all()) m.geometry = on ? light : m.userData.lod || geos[lv]; };
    W.detail = (l, thin) => {
      lv = l; if (l) geos[l - 1] ??= leaf(...[[12, 2], [24, 4]][l - 1]);
      if (PHONE) return W.trim(W.trimmed || 0);
      if (l === 0) geos[0] = thin ? g : fine ??= leaf(22, 2); // enough joints to bend neatly around the fish
      geos[l] ??= leaf(...[[12, 2], [24, 4], [40, 4]][l]);
      if (l && !more) {
        const tall = [], low = [];
        for (let k = 0; k < 3200; k++) { const p = spot(20, 58); if (inTube(p.i, 6) && p.d < 24 || atGate(p) || p.d < 30 && rnd() < reef(p.i) * .93) continue; const c = pick(cols), H = rnd(22, 37);
          for (let j = 0; j < 5; j++) { const x = p.x + rnd(-.6, .6), z = p.z + rnd(-.6, .6), y = ground(x, z) - .2; tall.push({ x, y, z, s: V3(rnd(.46, .8), Math.min(H * rnd(.6, 1.12), (SURF - 3 - y) * 1.05), rnd(.12, .6)), ry: rnd(6.28), c: c.clone().multiplyScalar(rnd(.75, 1.2)) }); } }
        for (let k = 0; k < 4200; k++) { const p = spot(4.5, 34); if (inTube(p.i, 6) && p.d < 13 || atGate(p) || rnd() < reef(p.i) * .6) continue; const c = pick(cols);
          for (let j = 0; j < 6; j++) { const x = p.x + rnd(-.7, .7), z = p.z + rnd(-.7, .7); low.push({ x, y: ground(x, z) - .1, z, s: V3(rnd(.07, .14), rnd(.7, 2.3), rnd(.2, .7)), ry: rnd(6.28), c: c.clone().multiplyScalar(rnd(.8, 1.3)) }); } }
        more = [...scatter(g, gm, tall.sort(() => rnd() - .5), 40), ...scatter(g, gm, low.sort(() => rnd() - .5), 40)]; more.forEach(m => { m.userData.full = m.count; });
      }
      W.grass.forEach((m, i) => { m.geometry = geos[l]; m.count = Math.ceil(full[i] * (thin ? .6 : 1)); });
      for (const m of more || []) { m.visible = l > 0; m.geometry = geos[l]; m.count = Math.ceil(m.userData.full * (l === 2 ? 1 : .5)); }
    };
  }

  // jungle giants: kelp trunks with hanging leaves, and ferns at their feet
  {
    const H = 30, parts = [], leafC = (y0, k) => () => C(k ? '#8a8a35' : '#6f7f2e').multiplyScalar(.8 + .5 * y0 / H);
    const stem = y => V3(Math.sin(y * .22) * .7, y, Math.cos(y * .17) * .6);
    parts.push(paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, 5, 10, 15, 20, 25, 30].map(stem)), pc(20, 10), .26, pc(6, 5)), '#6b5a2a'));
    for (let k = 0; k < 30; k++) { const y = 3 + k * .9, a = k * 2.4, o = stem(y), L = rnd(3.2, 5), dx = Math.cos(a), dz = Math.sin(a), wv = rnd(6); parts.push(paint(surf((u, v) => { const w = Math.sin(Math.pow(u, .7) * 3.05) * .55, r = u * L, e = (v - .5) * 2; return V3(o.x + dx * r - dz * e * w, o.y + u * 1.5 - u * u * 3.2 + Math.sin(u * 13 + wv + e) * .13 * Math.abs(e), o.z + dz * r + dx * e * w); }, pc(7, 4), 2), leafC(y, k % 3 === 0))); if (k % 2) parts.push(ball(.2, '#a39a45', o.x + dx * .35, y, o.z + dz * .35, 1, 1.4, 1, 6)); }
    const kelp = [], fern = [];
    for (let k = 0; k < 130; k++) { const p = k < 60 ? spot(6.5, 12) : spot(11, 40); if (inTube(p.i, 8) && p.d < 18) continue; if (atGate(p) || p.d < 20 && rnd() < reef(p.i) * .8) continue; const y = ground(p.x, p.z) - .3; kelp.push({ x: p.x, y, z: p.z, s: Math.min(rnd(.8, 1.15), (SURF - 2 - y) / 31), ry: rnd(6.28), c: C('#fff').multiplyScalar(rnd(.8, 1.15)) }); }
    scatter(join(parts), mat({ SWAY: 1, h: H, double: 1, trans: .8, spec: .2, rim: .08, bump: .25 }), kelp);
    const fp = [];
    for (let f = 0; f < 9; f++) { const a = f * .698 + rnd(.3), L = rnd(3, 4.4), ca = Math.cos(a), sa = Math.sin(a), at = u => V3(ca * L * u * .85, L * (1.25 * u - .8 * u * u), sa * L * u * .85), pos = [];
      for (let k = 1; k < 15; k++) for (const s of [-1, 1]) { const u = k / 15, o = at(u), o2 = at(u + .05), w = Math.sin(Math.pow(u, .6) * 3.0) * 1.05, t = o.clone().add(V3(-sa * s * w + ca * .35, -.12 * w, ca * s * w + sa * .35)), m = o.clone().lerp(t, .45).add(V3(ca * .12, .1, sa * .12)); for (const q of [o, m, t, o, t, o2]) pos.push(q.x, q.y, q.z); }
      const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fg.computeVertexNormals(); fp.push(paint(fg, (x, y, z) => C('#3c7a34').lerp(C('#a3b845'), clamp(Math.hypot(x, z) / 4))), paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, .3, .6, .95].map(at)), pc(6, 4), .05, pc(4, 3)), '#5d5a28')); }
    for (let k = 0; k < 300; k++) { const p = k < 180 ? spot(3.8, 9) : spot(8, 28); if (inTube(p.i, 6) && p.d < 14) continue; if (atGate(p)) continue; fern.push({ x: p.x, y: ground(p.x, p.z) - .1, z: p.z, s: rnd(.55, 1.25), ry: rnd(6.28), c: C('#fff').multiplyScalar(rnd(.75, 1.15)) }); }
    scatter(join(fp), mat({ SWAY: 1, h: 4, double: 1, trans: .8, rim: .05 }), fern);
  }

  // coral garden
  const bright = ['#ff6a7c', '#ff8f4a', '#f5bd42', '#a866e6', '#ff78b4', '#e6433c', '#45c9ae', '#6a86f0'].map(C);
  const on = (p, sink = .2) => ({ ...p, y: ground(p.x, p.z) - sink, ry: rnd(6.28) });
  {
    const tubes = []; for (let i = 0; i < 9; i++) { const a = i * 2.4, r = .18 + i * .1, h = 1.1 + rnd(1.7), R = .2 + rnd(.12); const pr = [[R * .7, 0], [R * .85, h * .5], [R * 1.25, h * .93], [R * 1.2, h], [R * .85, h * .97], [R * .7, h * .6]].map(q => new THREE.Vector2(...q)); tubes.push(paint(new THREE.LatheGeometry(pr, pc(12, 7)).rotateX(rnd(-.15, .15)).translate(Math.cos(a) * r, 0, Math.sin(a) * r), (x, y) => C('#8a8a9a').lerp(C('#ffffff'), clamp(y / h)))); }
    const br = []; (function grow(p, dir, len, rad, dep) { const e = p.clone().addScaledVector(dir, len); const c = new THREE.CatmullRomCurve3([p, p.clone().lerp(e, .5).add(V3(rnd(-.06, .06), .05, rnd(-.06, .06))), e]); br.push(paint(new THREE.TubeGeometry(c, 1, rad, pc(5, 4)), dep > 2 ? '#a9a9b5' : '#e8e8f0')); if (!PHONE || !dep) br.push(ball(rad * 1.25, dep ? '#dcdce4' : '#ffffff', e.x, e.y, e.z, 1, 1, 1, pc(dep ? 4 : 5, 4))); if (dep) for (let i = 0; i < 3; i++) { const a = i * 2.1 + rnd(1); grow(e, dir.clone().multiplyScalar(.8).add(V3(Math.cos(a) * .7, .25, Math.sin(a) * .7)).normalize(), len * .74, rad * .74, dep - 1); } })(V3(0, 0, 0), V3(0, 1, 0), .9, .2, 3);
    const brain = paint(warp(new THREE.SphereGeometry(1, pc(32, 18), pc(20, 11)), v => { const s = Math.sin(v.x * 9 + Math.sin(v.z * 7) * 1.4) * Math.sin(v.y * 6 + v.z * 8 + Math.sin(v.x * 6)); v.multiplyScalar(1 + .06 * s); v.y *= .75; }), (x, y, z) => C('#8d8d99').lerp(C('#ffffff'), sstep(.85, 1.04, Math.hypot(x, y / .75, z))));
    const fan = paint(surf((u, v) => { const a = (v - .5) * 2.5, r = u * (2 + .25 * Math.sin(v * 19)); return V3(Math.sin(a) * r, Math.cos(a) * r, .12 * Math.sin(v * 26) * u + .2 * Math.sin(u * 4)); }, pc(14, 6), pc(60, 26)), (x, y) => C('#a0a0b0').lerp(C('#fff'), .5 + .5 * Math.sin(Math.hypot(x, y) * 9)));
    const mk = (n, a, b, s1, s2) => { const l = []; for (let i = 0; i < n * 1.5; i++) { const p = i < n * .5 ? spot(a, b) : reefSpot(a, b * .75); if (inTube(p.i, 8) && p.d < 16) continue; const k = rnd(s1, s2) * mix(.75, 1.5, sstep(6, 22, p.d)); l.push({ ...on(p), s: k, c: pick(bright) }); } return l; };
    scatter(join(tubes), solid, mk(190, 6, 30, .8, 1.7));
    scatter(join(br), solid, mk(190, 6, 30, .8, 1.7));
    scatter(brain, solid, mk(130, 6, 32, .7, 2));
    // table coral
    scatter(paint(surf((u, v) => { const a = v * 6.2832, r = u < .35 ? .22 + .1 * Math.cos(u * 9) : .2 + (u - .35) * 2.9 * (1 + .09 * Math.sin(a * 5) + .05 * Math.sin(a * 11)); return V3(Math.cos(a) * r, u < .35 ? u * 2.6 : .91 + Math.pow(u - .35, .6) * .42 + .05 * Math.sin(a * 7) * u, Math.sin(a) * r); }, pc(12, 8), pc(44, 22)), (x, y, z) => C('#8f8a9c').lerp(C('#ffffff'), sstep(.6, 2, Math.hypot(x, z)))), mat({ double: 1, bump: 1, soft: .8, spec: .1 }), mk(70, 7.5, 30, .9, 1.9));
    // lacy sea fans
    { const pos = []; (function br(x, y, a, L, w, d) { const X = x + Math.sin(a) * L, Y = y + Math.cos(a) * L, nx = Math.cos(a) * w, ny = -Math.sin(a) * w, z0 = .12 * Math.sin(x * 2), z1 = .12 * Math.sin(X * 2); pos.push(x - nx, y - ny, z0, x + nx, y + ny, z0, X + nx * .8, Y + ny * .8, z1, x - nx, y - ny, z0, X + nx * .8, Y + ny * .8, z1, X - nx * .8, Y - ny * .8, z1); if (d) { br(X, Y, a + rnd(.22, .5), L * .84, w * .78, d - 1); br(X, Y, a - rnd(.22, .5), L * .84, w * .78, d - 1); } })(0, 0, 0, .75, .075, 7);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); scatter(paint(g, (x, y) => C('#8a7f96').lerp(C('#ffffff'), clamp(y / 3))), mat({ SWAY: 1, h: 3.5, double: 1, trans: 1, soft: .8 }), mk(120, 6.5, 26, .9, 1.8)); }
    // anemones: soft swaying tentacles with bright tips
    for (const [base, mid, tip, n] of [['#5a2f7a', '#c77be0', '#ffc2f0', 34], ['#1f5f52', '#6fcf8a', '#f4ffb0', 26], ['#8a3a2a', '#ff9a6a', '#ffe9b8', 26]]) {
      const l = [], cb = C(base), cm2 = C(mid), ct = C(tip); for (let k = 0; k < 62; k++) { const a = k * 2.39996, r = Math.sqrt(k / 62), L = rnd(1.5, 2.3) * (1.1 - r * .25), b = V3(Math.cos(a) * r * 1.15, .55 - r * r * .35, Math.sin(a) * r * 1.15), d = V3(Math.cos(a) * r * .8, 1, Math.sin(a) * r * .8).normalize(), R = PHONE ? [.17, .15, .18, .08] : [.12, .11, .1, .1, .135, .07], U = PHONE ? [0, .5, .9, 1] : [0, .3, .6, .84, .94, 1]; if (PHONE && k % 2) continue;
        l.push(paint(surf((u, v) => { const i = Math.round(u * pc(5, 3)), t = v * 6.2832, rr = R[i]; u = U[i]; const o = b.clone().addScaledVector(d, u * L).add(V3(Math.cos(a) * u * u * r * .5, 0, Math.sin(a) * u * u * r * .5)); return o.add(V3(Math.cos(t) * rr, 0, Math.sin(t) * rr)); }, pc(5, 3), pc(5, 3)), (x, y) => { const q = clamp((y - .2) / L); return cb.clone().lerp(cm2, sstep(0, .6, q)).lerp(ct, sstep(.68, .92, q)); })); }
      l.push(paint(new THREE.CylinderGeometry(1.2, .8, .9, pc(20, 12), 1).translate(0, .05, 0), base));
      const list = []; for (let i = 0; i < n * 1.7; i++) { const p = reefSpot(i < n * .8 ? 4.6 : 7, i < n * .8 ? 9 : 22); if (inTube(p.i, 8) && p.d < 16) continue; list.push({ ...on(p, 0), s: rnd(.75, 1.6), c: C('#fff').multiplyScalar(rnd(.85, 1.15)) }); }
      scatter(join(l), mat({ ANEM: 1, double: 1, soft: .7, trans: .5, glow: .05, rim: .2, spec: .25 }), list);
    }
    scatter(fan, mat({ double: 1, trans: .8, bump: .5, soft: .6 }), mk(60, 6, 30, .8, 1.7));
    const st = warp(new THREE.ExtrudeGeometry(starShape(1, .45), { depth: .1, bevelEnabled: true, bevelSize: .16, bevelThickness: .14, bevelSegments: pc(2, 1) }), v => { v.z += .25 * (1 - Math.min(1, Math.hypot(v.x, v.y))) * (v.z > .05 ? 1 : 0); }).rotateX(-Math.PI / 2);
    scatter(paint(st, '#fff'), solid, mk(110, 4, 20, .5, .9).map(p => ({ ...p, y: p.y + .25 })));
    scatter(spiral(4, .45, .42, 1.5, '#fff1dc', '#ff9f7a', pc(.45, .36)), glossy, mk(80, 4, 22, .5, 1).map(p => ({ ...p, y: p.y + .4, rx: 1.2 })));
    const sc = scallop('#fff4e6', '#ffb3a7', pc(.5, .4)); scatter(sc, mat({ double: 1, spec: .6 }), mk(100, 4, 20, .6, 1.2).map(p => ({ ...p, y: p.y + .22, rx: rnd(-.2, .25) })));
  }
  // rocks
  const rock = mat({ spec: .05, bump: 1.5, rim: .08 });
  const rockG = (s => { seed = s; return paint(warp(new THREE.SphereGeometry(1, pc(30, 18), pc(20, 12)), v => { const n = noise(v.x * 1.6 + 5, v.z * 1.6 + v.y * 2) * .5 + noise(v.x * 4, v.z * 4 + v.y * 5) * .14; v.multiplyScalar(.75 + n); v.y *= .9; }), (x, y, z) => C('#76796f').lerp(C('#a8987f'), noise(x * 2, z * 2 + y * 2)).lerp(C('#6f8f4c'), sstep(.5, .95, y) * .8)); })(99);
  rockG.computeVertexNormals();
  {
    const l = []; for (let i = 0; i < 75; i++) { const p = spot(15, 46); if (inTube(p.i, 10) && p.d < 24) continue; const s = rnd(2, 5.5) * mix(.7, 1.3, sstep(15, 40, p.d)); const y = ground(p.x, p.z); l.push({ x: p.x, y, z: p.z, s: V3(s, s * rnd(.8, 1.7), s), ry: rnd(6.28), c: C('#fff').multiplyScalar(rnd(.8, 1.1)) }); W.solids.push({ p: V3(p.x, y, p.z), r: s * .98 }); }
    scatter(rockG, rock, l); W.solids = W.solids.filter(o => !built({ x: o.p.x, z: o.p.z, s: { x: o.r / .98 } }));
  }
  // rock arches over the path, dressed with coral
  for (const i of [inv(-104), inv(-345)]) {
    const t = tangent(i), q = path[i], l = []; const side = V3(-t.z, 0, t.x).normalize();
    for (let k = 0; k <= 12; k++) { const a = k / 12 * Math.PI, R = 12.5, p = q.clone().addScaledVector(side, Math.cos(a) * R); p.y = q.y - 7 + Math.sin(a) * (R + 5); const s = 3.9 - Math.sin(a) * 1.1; l.push({ x: p.x, y: p.y, z: p.z, s, ry: k * 2, rx: k }); W.solids.push({ p, r: s * .9 }); }
    scatter(rockG, rock, l);
    const b = []; for (let k = 1; k < 12; k++) { const a = k / 12 * Math.PI, p = q.clone().addScaledVector(side, Math.cos(a) * 16).addScaledVector(t, rnd(-1, 1)); p.y = q.y - 7 + Math.sin(a) * 20.5; b.push({ x: p.x, y: p.y, z: p.z, s: rnd(1, 1.8), ry: rnd(6), rz: Math.cos(a) * -1, c: pick(bright) }); }
    scatter(fishTailCoral(), solid, b);
  }
  function fishTailCoral() { const l = []; for (let i = 0; i < 7; i++) { const a = i * .9; l.push(paint(new THREE.CapsuleGeometry(.16, .9, pc(4, 2), pc(8, 5)).translate(0, .5, 0).rotateZ(.5 * Math.cos(a)).rotateX(.5 * Math.sin(a)), (x, y) => C('#b5b5c5').lerp(C('#fff'), clamp(y)))); } return join(l); }

  // the giant swim-through shell
  {
    const n = TUBE.b - TUBE.a, cA = C('#fff0d6'), cB = C('#ff8f6b'), cP = C('#ff6f91');
    const g = surf((u, v) => { const i = TUBE.a + u * n, k = Math.floor(i), p = path[k].clone().lerp(path[Math.min(N, k + 1)], i - k), t = tangent(k), s = V3(-t.z, 0, t.x).normalize(), up = s.clone().cross(t).negate(); if (up.y < 0) up.negate(); const a = v * 6.28318, R = tubeR(i) * (1 + .035 * Math.cos(u * 42 * 6.283)) + .35 * Math.cos(a * 9); return p.addScaledVector(s, Math.cos(a) * R).addScaledVector(up, Math.sin(a) * R); }, 340, 90);
    { const a = g.attributes.normal, v = V3(), w = V3(); for (let i = 0; i <= 340; i++) { v.fromBufferAttribute(a, i * 91).add(w.fromBufferAttribute(a, i * 91 + 90)).normalize(); a.setXYZ(i * 91, v.x, v.y, v.z); a.setXYZ(i * 91 + 90, v.x, v.y, v.z); } }
    const arr = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i <= 340; i++) for (let j = 0; j <= 90; j++) { const u = i / 340, e = Math.max(sstep(.045, 0, u), sstep(.955, 1, u)); const s = .5 + .5 * Math.sin(u * 60 + Math.sin(j / 90 * 6.283 * 3) * 1.1); const c = cA.clone().lerp(cB, s > .5 ? .95 : .08).lerp(cP, e); arr.set([c.r, c.g, c.b], (i * 91 + j) * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    noShadow(add(g, mat({ SHELL: 1, double: 1, spec: .5, rim: .3, bump: .1 })));
    // the tall spire on top, so it reads as a seashell from afar
    const m = Math.round(TUBE.a + n * .36), p = path[m];
    const sp = noShadow(add(spiral(4.5, 5, 4.8, 11, '#fff0d6', '#e58a68'), mat({ double: 1, spec: .5, rim: .3, bump: .35 }), p.x, p.y + 12.2, p.z)); sp.rotation.set(-.1, .4, .12);
  }

  // giant clams with pearls
  for (const [z, sd] of [[-46, -1], [-178, 1], [-318, 1], [-405, -1]]) {
    const i = inv(z), t = tangent(i), q = path[i], x = q.x - t.z * sd * 9.5, zz = q.z + t.x * sd * 9.5, y = ground(x, zz) + .9;
    const g = new THREE.Group(); g.position.set(x, y, zz); g.rotation.y = Math.atan2(x - q.x, zz - q.z); scene.add(g); g.scale.setScalar(3.6);
    const m = mat({ double: 1, spec: .6, rim: .3, bump: .35 }), lo = new THREE.Mesh(scallop('#ffd9ec', '#b06be0'), m), hi = new THREE.Mesh(lo.geometry, m);
    lo.scale.y = -1; lo.position.y = .1; const hinge = new THREE.Group(); hinge.add(hi); hinge.position.y = .12; g.add(lo, hinge);
    const pearl = new THREE.Mesh(ball(.26, '#fff6fb', 0, 0, 0, 1, 1, 1, 32), mat({ spec: 1.6, rim: .9 })); pearl.position.set(0, .1, -.55); g.add(pearl);
    W.clams.push({ pos: V3(x, y + 1, zz), hinge, pearl, open: 0, taken: false });
  }

  // creatures
  {
    const cols = [['#ff5fb0', '#ffd6f0'], ['#9a6bff', '#dccbff'], ['#ff8f6a', '#ffe0c8']];
    const spots = [[-72, 3, 1], [-112, -4, -3], [-140, 4, 2], [-290, -3, 1], [-312, 4, -2], [-335, -4, 3], [-378, 3, -2], [-392, -4, 2], [-418, 4, 0]];
    spots.forEach(([z, off, dy], k) => {
      const [a, b] = cols[k % 3], ca = C(a), cb = C(b), l = [];
      for (const [R, hh, dim] of [[1.6, 1.45, 1], [1.15, .95, .8]]) l.push(paint(surf((u, v) => { const t = v * 6.2832, th = u * 1.9, lob = 1 + .045 * Math.cos(t * 16) * u * u; return V3(Math.cos(t) * Math.sin(th) * R * lob, Math.cos(th) * hh + .05 * Math.cos(t * 16) * u * u, Math.sin(t) * Math.sin(th) * R * lob); }, pc(22, 10), pc(64, 34)), (x, y, z) => { const t = Math.atan2(z, x), r = Math.hypot(x, z) / R; return ca.clone().lerp(cb, clamp(.55 * sstep(.75, 1, Math.cos(t * 16)) * r + .8 * sstep(.86, 1, r) * sstep(.5, -.1, y) + .5 * sstep(.35, .1, r))).multiplyScalar(dim); }));
      for (let j = 0; j < 5; j++) { const r = j * 1.2566, L = rnd(2.8, 4); l.push(paint(surf((u, v) => { const e = v - .5, wv = Math.sin(u * 22 + j) * .3 * Math.abs(e) * 2; return V3(Math.cos(r) * (.35 + wv * .6) - Math.sin(r) * e * .75 * (1 - u * .7), -.1 - u * L, Math.sin(r) * (.35 + wv * .6) + Math.cos(r) * e * .75 * (1 - u * .7)); }, pc(34, 14), pc(4, 2)), b)); }
      for (let j = 0; j < 16; j++) { const r = j * .3927, L = rnd(3, 5); l.push(paint(new THREE.CylinderGeometry(.028, .008, L, pc(4, 3), pc(10, 5)).translate(Math.cos(r) * 1.45, -L / 2 + .1, Math.sin(r) * 1.45), a)); }
      const i = inv(z), t = tangent(i), q = path[i], m = add(join(l), mat({ JELLY: 1, double: 1, glass: 1, alpha: .42, rim: 1.3, glow: .45, trans: 1.2, soft: .8, spec: .6 }), q.x - t.z * off, q.y + Math.max(dy, 1), q.z + t.x * off);
      m.rotation.y = Math.atan2(t.x, t.z) + Math.PI; W.jellies.push({ m, base: m.position.clone(), ph: k * 1.7, sq: 0 });
    });
    // grumpy crab
    const i = inv(-130), q = path[i], x = q.x - 6.5, z = q.z, y = ground(x, z), g = new THREE.Group(), cm = mat({ double: 1, spec: .8, rim: .2, bump: .22, soft: .35 }), r = '#d9472f', d = '#a83224';
    const body = [paint(warp(new THREE.SphereGeometry(1.5, 56, 32), v => { const a = Math.atan2(v.z, v.x), e = Math.hypot(v.x, v.z) / 1.5; v.x *= 1.3; v.z *= .95; v.y *= v.y > 0 ? .62 : .5; const k = 1 + .05 * Math.max(0, Math.sin(a * 16)) * e * e * (v.z > -.4 ? 1 : 0); v.x *= k; v.z *= k; v.y += 1.5; }), (x, y, z) => C('#d8472c').lerp(C('#8c241c'), sstep(.45, .7, noise(x * 1.7 + 4, z * 1.7)) * .7).lerp(C('#f2c9a0'), sstep(1.5, 1.05, y)))];
    for (const s of [-1, 1]) {
      body.push(paint(new THREE.CylinderGeometry(.1, .17, .7, 10).translate(s * .5, 2.5, .85), '#b03a26'), ball(.3, '#f6efdd', s * .5, 2.95, .9, 1, 1, 1, 20), ball(.2, '#a8781e', s * .48, 2.95, 1.03, 1, 1, 1, 18), ball(.13, '#050608', s * .47, 2.95, 1.13, 1, 1, 1, 14), ball(.045, '#ffffff', s * .5 + .07, 3.05, 1.23, 1, 1, 1, 8));
      body.push(paint(new THREE.SphereGeometry(.335, 20, 10, 0, 6.2832, 0, 1.15).rotateX(.5).rotateZ(s * .35).translate(s * .5, 2.96, .9), '#b03a26'));
      for (let j = 0; j < 4; j++) { const z0 = j * .5 - 1, A0 = V3(s * 1.5, 1.35, z0), B0 = V3(s * (2.5 - Math.abs(j - 1.5) * .1), 2.05, z0 * 1.5), C0 = V3(s * 3.2, .9, z0 * 1.9), D0 = V3(s * 3.5, -.1, z0 * 2.1); [[A0, B0, .2, .17], [B0, C0, .17, .12], [C0, D0, .11, .02]].forEach(([p, q, a, b], n) => { const L = p.distanceTo(q), c = new THREE.CylinderGeometry(b, a, L, 8).translate(0, L / 2, 0); c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), q.clone().sub(p).normalize())).translate(p.x, p.y, p.z); body.push(paint(c, ['#c43d28', '#a83224', '#e0a078'][n])); }); }
    }
    body.push(paint(new THREE.TorusGeometry(.26, .045, 6, 14, Math.PI).translate(0, 1.3, 1.45), '#5e1712'));
    g.add(new THREE.Mesh(join(body), cm)); const claws = [];
    for (const s of [-1, 1]) { const c = new THREE.Group(); const half = k => paint(warp(new THREE.SphereGeometry(.85, 18, 12), v => { v.y = v.y * .42 + k * .28; v.z *= 1.35; v.x *= .6; }), r); const up = new THREE.Mesh(join([half(1)]), cm), lo = new THREE.Mesh(join([half(-1), paint(new THREE.CapsuleGeometry(.22, 1, 4, 8).rotateX(1.2).translate(-s * .2, -.5, -1.3), d)]), cm); c.add(up, lo); c.position.set(s * 2.3, 2.3, 1.6); g.add(c); claws.push({ c, up, s }); }
    g.position.set(x, y, z); g.scale.setScalar(1.15); scene.add(g); W.crab = { g, claws, home: V3(x, y, z), pos: V3(x, y + 2, z), side: V3(-tangent(i).z, 0, tangent(i).x) };
  }

  // sea turtles gliding over the reefs
  {
    const sk = C('#7d9a5e'), dk = C('#3f5a3c'), skin = (x, y, z) => dk.clone().lerp(sk, sstep(.3, .55, noise(x * 5 + 20, z * 5 + y * 3)));
    const scute = (x, y, z) => { const px = x * 1.5, pz = z * 1.25, hx = Math.round(px), hz = Math.round(pz + (hx & 1) * .5), d = Math.max(Math.abs(px - hx), Math.abs(pz + (hx & 1) * .5 - hz)); return C('#8a5a2c').lerp(C('#c9954a'), noise(x * 6, z * 2) * .9).lerp(C('#2f2416'), sstep(.38, .49, d)); };
    const tm = mat({ double: 1, spec: .35, rim: .2, soft: .3, bump: .5 }), fl = (L, w) => paint(surf((u, v) => { const e = (v - .5) * 2; return V3(u * L, .1 * Math.sin(u * 3) + .13 * (1 - e * e) * (1 - u), u * u * L * .45 + e * w * Math.pow(Math.sin(Math.PI * (.18 + .8 * u)), .7)); }, 14, 6), skin);
    W.turtles = [[145, 15, 1], [605, 17, -1], [845, 15, 1]].map(([i, r, dir]) => {
      const g = new THREE.Group(), shell = paint(warp(new THREE.SphereGeometry(1, 56, 36), v => { v.x *= 1.9; v.z *= 2.4 * (1 + .06 * v.z); v.y *= v.y > 0 ? 1.05 : .4; }), (x, y, z) => y < -.02 ? C('#d9cc94') : scute(x, y, z));
      const h = [shell, paint(warp(new THREE.SphereGeometry(.62, 28, 20), v => { v.z *= 1.35; v.y *= .88; v.y += .15; v.z -= 3.15; }), skin), paint(new THREE.CylinderGeometry(.4, .62, 1, 14).rotateX(-1.5).translate(0, .02, -2.45), skin)];
      for (const s of [-1, 1]) h.push(ball(.16, '#0a0c0a', s * .47, .28, -3.5, 1, 1, 1, 14), ball(.045, '#ffffff', s * .57, .36, -3.6, 1, 1, 1, 8), paint(new THREE.SphereGeometry(.19, 16, 8, 0, 6.2832, 0, 1.2).rotateZ(-s * .5).translate(s * .46, .29, -3.5), dk));
      g.add(new THREE.Mesh(join(h), tm)); const fins = [];
      for (const s of [-1, 1]) for (const [L, w, z, f] of [[3.3, .62, -1.4, 1], [1.6, .5, 1.7, 0]]) { const m = new THREE.Mesh(fl(L, w), tm); m.scale.x = s; const p = new THREE.Group(); p.position.set(s * 1.35, -.05, z); p.add(m); g.add(p); fins.push({ p, s, f }); }
      g.scale.setScalar(1.25); scene.add(g); const q = path[i]; return { g, fins, c: V3(q.x, Math.min(SURF - 7, q.y + 11), q.z), r, dir, ph: i };
    });
  }

  // schools of fish
  {
    const kinds = [['#ffd23f', '#fff6c9', '#ff9f1c'], ['#3fa7ff', '#d6f0ff', '#ffe14d', '#ffffff'], ['#ff6fa3', '#ffe1ec', '#a94dff'], ['#8be04e', '#f4ffd1', '#20b38a', '#ffffff']];
    const wag = mat({ WAG: 1, double: 1, spec: .6, rim: .3, soft: .5, trans: .5, wag: 10 });
    [-24, -84, -125, -165, -285, -325, -370, -410, -445].forEach((z, k) => {
      const i = inv(z), q = path[i], n = 16, m = new THREE.InstancedMesh(fishGeo(kinds[k % 4][0], kinds[k % 4][1], kinds[k % 4][2], kinds[k % 4][3], pc(.4, .3)), wag, n); m.frustumCulled = false; scene.add(m); m.material.side = THREE.DoubleSide;
      const c = V3(q.x + (k % 2 ? -1 : 1) * 13, q.y + 4 + (k % 3) * 2, q.z);
      W.schools.push({ m, c, dir: k % 2 ? 1 : -1, f: Array.from({ length: n }, () => ({ a: rnd(-.9, .9), r: rnd(7, 11), y: rnd(-2.4, 2.4), s: rnd(.45, .8), push: V3(0, 0, 0) })), sp: rnd(.28, .42), R: 1 });
    });
  }

  // coins: trails that show the way, plus little detours
  const coins = [];
  const coin = (p, extra) => { p.y = Math.max(p.y, ground(p.x, p.z) + 1.6); coins.push({ p, base: p.clone(), got: false, ph: coins.length * .35, ...extra }); };
  const frame = i => { const t = tangent(i), s = V3(-t.z, 0, t.x).normalize(); return { q: path[i], t, s }; };
  for (let i = 45; i < END - 12; i += 6) {
    const k = Math.floor(i / 6), run = Math.floor(k / 11); if (k % 11 > 7) continue;
    const { q, s } = frame(i), a = k * .55, amp = inTube(i, 4) ? 3.6 : run % 3 === 0 ? 0 : 2.6, p = q.clone();
    if (run % 3 === 1 || inTube(i, 4)) p.addScaledVector(s, Math.cos(a) * amp).add(V3(0, Math.sin(a) * amp, 0)); else if (run % 3 === 2) p.addScaledVector(s, Math.sin(a) * amp);
    coin(p);
  }
  // the three hidden golden shells, each with a ring of coins
  const gs = spiral(4, .5, .46, 1.7, '#ffd34d', '#ffef9f'); gs.translate(0, -.7, 0);
  for (const [z, sd, d, dy] of [[-58, 1, 23, 1], [-155, -1, 20, 1], [-352, 1, 24, 3]]) {
    const { q, s } = frame(inv(z)), p = q.clone().addScaledVector(s, sd * d); p.y = Math.max(ground(p.x, p.z) + 4.5, q.y + dy - 3);
    for (const o of W.solids) if (o.p.distanceTo(p) < o.r + 5) { const k = p.clone().sub(o.p).setY(0).normalize(); p.addScaledVector(k, o.r + 5 - o.p.distanceTo(p)); }
    p.y = Math.max(p.y, ground(p.x, p.z) + 4);
    const m = add(gs, mat({ double: 1, ink: 1, spec: 1.5, glow: .9, rim: .8 }), p.x, p.y, p.z); m.scale.setScalar(1.15); W.secrets.push({ m, p, got: false });
    for (let k = 0; k < 8; k++) coin(p.clone().add(V3(Math.cos(k * .785) * 3.4, 0, Math.sin(k * .785) * 3.4)));
    for (let k = 1; k < 4; k++) coin(q.clone().lerp(p, .25 + k * .17));
  }
  {
    const g = join([paint(new THREE.CylinderGeometry(.72, .72, .16, 32).rotateX(Math.PI / 2), '#ff9d0a'), paint(new THREE.TorusGeometry(.72, .13, 10, 32), '#ffb52e'), paint(new THREE.ExtrudeGeometry(starShape(.46, .5), { depth: .26, bevelEnabled: false }).translate(0, 0, -.13), '#ffe28a')]);
    const m = new THREE.InstancedMesh(g, mat({ GOLD: 1, ink: 1, spec: 2, glow: .12, rim: .2 }), coins.length); m.frustumCulled = false; scene.add(m); W.coins = coins; W.coinMesh = m;
  }

  // power pickups inside bubbles
  {
    const bolt = new THREE.Shape(); [[.12, 1], [-.55, -.12], [-.05, -.12], [-.2, -1], [.55, .22], [.05, .22], [.4, 1]].forEach((p, i) => bolt[i ? 'lineTo' : 'moveTo'](...p));
    const ex = { depth: .25, bevelEnabled: true, bevelSize: .07, bevelThickness: .07, bevelSegments: 2 };
    const nitro = paint(new THREE.ExtrudeGeometry(bolt, ex).translate(0, 0, -.12), (x, y) => C('#ff3d6e').lerp(C('#ffb02e'), y * .5 + .5));
    const magnet = join([paint(new THREE.TorusGeometry(.55, .22, 12, 24, Math.PI).rotateZ(Math.PI), '#ff3b4e'), ...[-1, 1].flatMap(s => [paint(new THREE.CylinderGeometry(.22, .22, .5, 16).translate(s * .55, .25, 0), '#ff3b4e'), paint(new THREE.CylinderGeometry(.22, .22, .3, 16).translate(s * .55, .65, 0), '#ffffff')])]);
    const bub = new THREE.SphereGeometry(1.75, 32, 20);
    const bubs = { nitro: paint(bub.clone(), '#ffb27a'), magnet: paint(bub.clone(), '#a5c8ff') };
    for (const [z, kind, off] of [[-38, 'nitro', 0], [-92, 'magnet', 2], [-150, 'nitro', -2], [-196, 'magnet', 0], [-276, 'nitro', 0], [-338, 'magnet', -2], [-362, 'nitro', 2], [-428, 'nitro', 0]]) {
      const { q, s } = frame(inv(z)), g = new THREE.Group(); g.position.copy(q).addScaledVector(s, off);
      const core = new THREE.Mesh(kind === 'nitro' ? nitro : magnet, mat({ ink: 1, spec: 1, glow: 1.1, rim: .6 })); g.add(core, noShadow(new THREE.Mesh(bubs[kind], mat({ alpha: .1, rim: 1.8, spec: 2 })))); scene.add(g);
      W.powers.push({ g, core, kind, back: 0, base: g.position.clone() });
    }
  }

  // finish gate: a coral ring, home sweet home
  {
    const q = path[END], t = tangent(END), g = new THREE.Group(); g.position.copy(q); g.lookAt(q.clone().sub(t)); const l = [];
    for (let k = 0; k < 46; k++) { const a = k / 46 * 6.2832, c = bright[k % bright.length]; l.push(ball(rnd(.9, 1.5), '#' + c.getHexString(), Math.cos(a) * 8.4, Math.sin(a) * 8.4, rnd(-.6, .6), 1, 1, 1, 12)); if (k % 2) { const f = fishTailCoral().rotateZ(a - Math.PI / 2).translate(Math.cos(a) * 9, Math.sin(a) * 9, 0); f.scale(1, 1, 1); const col = bright[(k * 3) % bright.length], ca = f.attributes.color; for (let i = 0; i < ca.count; i++) ca.setXYZ(i, ca.getX(i) * col.r, ca.getY(i) * col.g, ca.getZ(i) * col.b); l.push(f); } }
    g.add(new THREE.Mesh(join(l), mat({ spec: .3, glow: .1, bump: .9 })), noShadow(new THREE.Mesh(new THREE.CircleGeometry(7.9, 48), portalMat()))); scene.add(g); W.gate = g;
  }
  // tubular plants: tall clusters of hollow pipes with flared, glowing lips
  {
    const kinds = [['#2f6f5c', '#63c9a0', '#eaffb0'], ['#5b3a86', '#b07be0', '#ffd0f4'], ['#8a4a2c', '#f0904e', '#fff0b0']], H = 14; W.pipes = [];
    kinds.forEach(([lo, mid, lip], kind) => {
      const parts = [], a = C(lo), b = C(mid), c = C(lip), dark = a.clone().multiplyScalar(.28);
      for (let i = 0; i < 8; i++) {
        const an = i * 2.4 + kind, r0 = .35 + i * .17, h = H * (i === 0 ? 1 : rnd(.35, .9)), R = rnd(.3, .46), lean = rnd(.05, .13), ph = rnd(6), n = pc(16, 7), vs = pc(15, 7);
        // outside from root to lip, then back down the inside
        const prof = []; for (let k = 0; k <= n; k++) { const u = k / n; prof.push([R * (.62 + .3 * u + .55 * sstep(.86, 1, u) + .05 * Math.sin(u * h * 2.6)), u * h, 0]); } prof.push([R * 1.28, h + .05, 0], [R * .98, h - .12, 1], [R * .7, h - .9, 1], [R * .55, h - 2.2, 1]);
        const g = surf((u, v) => { const [r, y, ins] = prof[Math.round(u * (prof.length - 1))], t = v * 6.28318, rr = r * (1 + (ins || PHONE ? 0 : .07 * Math.cos(t * 5))); const off = r0 + y * lean + Math.sin(y * .45 + ph) * .28 * (y / H); return V3(Math.cos(an) * off + Math.cos(t) * rr, y, Math.sin(an) * off + Math.sin(t) * rr); }, prof.length - 1, vs);
        const col = g.attributes.position, arr = new Float32Array(col.count * 3), row = vs + 1; for (let q = 0; q < col.count; q++) { const k = Math.floor(q / row), [, y, ins] = prof[Math.min(k, prof.length - 1)], u = y / h, x = ins ? dark.clone().lerp(b, sstep(h - .9, h, y) * .6) : a.clone().lerp(b, sstep(0, .75, u)).lerp(c, sstep(.9, 1, u)).multiplyScalar(.86 + .14 * Math.sin(y * 2.6)); arr.set([x.r, x.g, x.b], q * 3); }
        g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); parts.push(g);
      }
      const l = []; for (let k = 0; k < 75; k++) { const p = k < 34 ? spot(5.5, 11) : spot(10, 34); if (inTube(p.i, 8) && p.d < 18 || atGate(p)) continue; if (W.solids.some(s => Math.hypot(s.p.x - p.x, s.p.z - p.z) < s.r)) continue; const s = rnd(.5, 1.25) * (p.d < 11 ? .85 : 1.1); if (W.coins.some(c => Math.hypot(c.p.x - p.x, c.p.z - p.z) < 2.2 + 3 * s)) continue; l.push({ x: p.x, y: ground(p.x, p.z) - .5, z: p.z, s, ry: rnd(6.28), c: C('#fff').multiplyScalar(rnd(.85, 1.15)) }); W.pipes.push(V3(p.x, ground(p.x, p.z) + H * s * .95, p.z)); }
      scatter(join(parts), mat({ SWAY: 1, h: H, double: 1, soft: .7, trans: .35, spec: .35, rim: .25, glow: .05, bump: .25 }), l);
    });
  }
  // ---------- the school, the homes and the little fish ----------
  {
    const wall = mat({ double: 1, spec: .3, bump: .4, soft: .6, rim: .2 }), lamp = () => mat({ glow: 1.1, ink: 1 });
    const box = (w, h, d, c, x, y, z) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c), ring = (r, t, c, x, y, z) => paint(new THREE.TorusGeometry(r, t, 10, 28).translate(x, y, z), c);
    const door = (c, y, z, x = 0, r = 1.15) => [ring(r, .27, c, x, y, z), ball(r, '#0b2a3d', x, y, z - .12, 1, 1, .28, 18)];
    const mound = r => ball(r, '#c9a273', 0, -r * .42, 0, 1, .46, 1, 24);
    const place = (g, m, o) => { const q = add(g, m, o.p.x, o.p.y, o.p.z); q.rotation.y = o.ry; return q; }, at = (o, x, y, z) => V3(x, y, z).applyAxisAngle(V3(0, 1, 0), o.ry).add(o.p);
    W.homes.forEach((h, k) => {
      const c = h.color, pale = '#' + C(c).lerp(C('#fff6e0'), .62).getHexString(), deep = '#' + C(c).multiplyScalar(.6).getHexString(), parts = [mound(5)], win = []; let z = 2.55, top = 6.6;
      if (k % 3 === 0) { parts.push(ball(3, pale, 0, .6, 0, 1, .9, 1, 30), spiral(3.5, 1.5, 1.35, 2.9, pale, c, .7).translate(0, 2.5, 0)); win.push([-1.75, 2.1, 1.75], [1.75, 2.1, 1.75]); z = 2.85; top = 7; }
      else if (k % 3 === 1) { // a tall pot with a lid and a chimney
        parts.push(paint(new THREE.LatheGeometry([[2.1, -1], [2.5, 0], [2.65, 1.6], [2.3, 3.4], [1.95, 4.3], [2.5, 4.7]].map(q => new THREE.Vector2(...q)), 28), (x, y) => C(pale).lerp(C(c), .5 + .5 * Math.sin(y * 3.4) > .72 ? .85 : .08)), ball(2.55, c, 0, 4.7, 0, 1, .55, 1, 26), paint(new THREE.CylinderGeometry(.42, .32, 2, 12, 1, true).translate(1.1, 6.1, 0), deep)); win.push([-1.15, 3.15, 2.05], [1.15, 3.15, 2.05]); z = 2.62; top = 8;
      } else { // a mushroom-shaped house
        parts.push(paint(new THREE.CylinderGeometry(1.9, 2.5, 4, 26, 1).translate(0, 1.2, 0), pale), paint(warp(new THREE.SphereGeometry(3.9, 34, 18), v => { v.y = v.y > 0 ? v.y * .72 : v.y * .12; v.y += 2.9; }), (x, y, q) => C(c).lerp(C('#fff6e0'), y > 3.1 && Math.sin(x * 2.3 + 1) * Math.sin(q * 2.3 + .4) > .55 ? .9 : 0))); win.push([-1.6, 2, 1.5], [1.6, 2, 1.5]); z = 2.42; top = 7.2;
      }
      parts.push(...door(c, 1.15, z)); place(join(parts), wall, h); h.lights = place(join(win.map(([x, y, q]) => ball(.5, '#ffe28a', x, y, q, 1, 1, .6, 14))), lamp(), h);
      h.door = at(h, 0, 1.1, z - .1); h.front = at(h, 0, 1.9, z + 2.6); h.top = at(h, 0, top, 0); W.solids.push({ p: at(h, 0, 1.4, 0), r: 3 });
    });
    { // school: a long coral hall with a bell tower and its name over the door
      const s = W.school, cream = '#ffe9c4', red = '#f0605a', parts = [mound(7.6), ball(1, cream, 0, 1, 0, 6.2, 3.1, 3.3, 34), ...door(red, 1.25, 3.25, 0, 1.3), box(7.4, 1.9, .35, '#2f7f8f', 0, 4.35, 2.7), box(.5, 1.6, .5, red, -2.6, 3.2, 2.45), box(.5, 1.6, .5, red, 2.6, 3.2, 2.45)];
      for (const x of [-5.3, 5.3]) parts.push(paint(new THREE.CylinderGeometry(1.25, 1.5, 5, 20, 1).translate(x, 1.6, 0), cream), spiral(3, .95, .85, 2.1, cream, red, .6).translate(x, 4.5, 0));
      for (const [x, z] of [[-.9, -.9], [.9, -.9], [-.9, .9], [.9, .9]]) parts.push(box(.28, 2.6, .28, cream, x, 5.1, z - .3)); parts.push(ball(1.7, red, 0, 6.5, -.3, 1, .55, 1, 22), paint(new THREE.LatheGeometry([[.05, 1], [.38, .9], [.5, .35], [.78, 0]].map(q => new THREE.Vector2(...q)), 18).translate(0, 4.75, -.3), '#ffc53a'));
      const F = { S: [15, 16, 16, 14, 1, 1, 30], C: [14, 17, 16, 16, 16, 17, 14], H: [17, 17, 17, 31, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], L: [16, 16, 16, 16, 16, 16, 31] }, u = .185; [...'SCHOOL'].forEach((ch, n) => F[ch].forEach((row, j) => { for (let b = 0; b < 5; b++) if (row >> (4 - b) & 1) parts.push(box(u, u, .2, '#fff3b8', (n * 6 + b - 17) * u, 4.95 - j * u, 2.95)); }));
      place(join(parts), wall, s); place(join([[-3.4, 1.9, 2.55], [3.4, 1.9, 2.55], [-5.3, 2.6, 1.35], [5.3, 2.6, 1.35]].map(([x, y, z]) => ball(.55, '#ffe28a', x, y, z, 1, 1, .5, 14))), lamp(), s); s.front = at(s, 0, 2.6, 6.5); for (const x of [-4, 0, 4]) W.solids.push({ p: at(s, x, 1, 0), r: 3.1 });
    }
    const km = () => mat({ WAG: 1, double: 1, spec: .8, rim: .3, soft: .6, trans: .6, glow: .08, wag: 12, ink: 1 });
    W.kids = W.homes.map(h => { const m = new THREE.Mesh(fishGeo(h.color, '#' + C(h.color).lerp(C('#ffffff'), .6).getHexString(), '#' + C(h.color).lerp(C('#ffffff'), .25).getHexString(), '#fffaf0', .6, h.bag), km()); m.visible = false; m.frustumCulled = false; scene.add(m); return m; });
  }
  W.hero = new THREE.Mesh(fishGeo('#ff7a1a', '#ffc46b', '#ffb02e', '#fffaf0'), mat({ WAG: 1, double: 1, spec: .9, rim: .25, soft: .6, trans: .6, glow: .06, wag: 9 })); scene.add(W.hero);
  return W;
}
