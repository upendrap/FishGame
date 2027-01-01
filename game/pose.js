// Gestures for the fish: a fin becomes an arm that waves, salutes or gives a thumbs up.
import * as THREE from 'three';
const V3 = (x, y, z) => new THREE.Vector3(x, y, z), d = V3(), f = V3(), n = V3(), A = new THREE.Matrix4(), B = new THREE.Matrix4();
const REST = [V3(.69, 0, .72), V3(0, 1, 0)];
// x = away from the body, y = up, -z = forwards. Where the fin points, which way it fans out, [length, width].
const POSES = {
  wave: t => { const a = .95 + .5 * Math.sin(t * 11); return [V3(Math.cos(a), Math.sin(a), -.15), V3(-Math.sin(a), Math.cos(a), 0), [1.25, 1.1]]; },
  salute: () => [V3(.93, .26, -.26), V3(-.33, .94, -.17), [1.5, .5]],
  thumb: () => [V3(.62, .12, -.7), V3(0, 1, 0), [.85, .42]],
};
// side: -1 left fin, 1 right fin. w: 0 at rest … 1 fully in the pose
export function pose(mesh, side, kind, w, t = 0) {
  const u = mesh.material.uniforms, m = side < 0 ? u.uFinL.value : u.uFinR.value; if (w < .002) { m.identity(); return; }
  const [pd, pf, size] = POSES[kind](t); d.copy(REST[0]).normalize().lerp(pd.normalize(), w); d.x *= side; d.normalize();
  f.copy(REST[1]).lerp(pf, w); f.x *= side; f.addScaledVector(d, -f.dot(d)).normalize(); n.crossVectors(d, f);
  const L = 1 + (size[0] - 1) * w, H = 1 + (size[1] - 1) * w; A.makeBasis(d.clone().multiplyScalar(L), f.clone().multiplyScalar(H), n.clone());
  d.copy(REST[0]).normalize(); d.x *= side; f.copy(REST[1]); n.crossVectors(d, f); B.makeBasis(d, f, n).transpose(); m.setFromMatrix4(A.multiply(B));
}
export const ease = (t, a, b, s = .22) => { const k = Math.max(0, Math.min(1, (t - a) / s, (b - t) / s)); return k * k * (3 - 2 * k); }; // up at a, down by b

// The show at the finish line: a somersault, a salute, a thumbs up with a wink, a wave, and round again
export const SHOW = 8.6;
export function show(mesh, T, calm) {
  const c = T % SHOW, u = mesh.material.uniforms, j = Math.max(0, Math.min(1, (c - .5) / 1.05)), sal = ease(c, 1.9, 3.5, .2), th = ease(c, 4, 6.3, .25), wv = ease(c, 6.7, 8.3), up = Math.sin(j * Math.PI);
  const kind = sal > 0 ? 'salute' : th > 0 ? 'thumb' : 'wave'; pose(mesh, 1, kind, Math.max(sal, th, wv), c); pose(mesh, -1, 'wave', ease(c, .6, 1.5), c);
  u.uThumb.value = th; u.uWink.value = Math.max(ease(c, 4.6, 5.5, .1), ease(c, 3.72, 3.9, .08)); u.uHold.value = Math.max(sal, th);
  u.uBend.value.set(-1.4, .46, -.8).multiplyScalar(sal); // the elbow
  const nod = ease(c, 4.6, 5.5, .2);
  return { up: up * 2.1 + Math.sin(T * 2.4) * .1, spin: calm ? 0 : -(j * j * (3 - 2 * j)) * Math.PI * 2, roll: nod * .16, lift: sal * .12 };
}
export function rest(mesh) { const u = mesh.material.uniforms; pose(mesh, 1, 'wave', 0); pose(mesh, -1, 'wave', 0); u.uThumb.value = u.uWink.value = u.uHold.value = 0; u.uBend.value.set(0, 0, 0); }
