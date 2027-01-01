// Steer by tilting the phone. Works from "which way is up", so it behaves the
// same in portrait and landscape and never drifts like a compass would.
let on = false, seen = 0, up = null, zero = null, base = 0, roll = 0, pitch = 0, listening = false;
const D = Math.PI / 180, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const angle = () => (screen.orientation?.angle ?? window.orientation ?? 0) * D;

function read(e) {
  if (e.beta == null || e.gamma == null) return;
  seen = performance.now(); const b = e.beta * D, g = e.gamma * D, a = angle();
  const x = -Math.cos(b) * Math.sin(g), y = Math.sin(b), z = Math.cos(b) * Math.cos(g); // "up", as the phone feels it
  const r = -Math.asin(Math.max(-1, Math.min(1, x * Math.cos(a) - y * Math.sin(a)))), p = Math.atan2(x * Math.sin(a) + y * Math.cos(a), z);
  if (!up) { roll = r; pitch = p; } else { roll += (r - roll) * .35; pitch += wrap(p - pitch) * .35; }
  up = true; if (zero === null) zero = pitch;
}
function listen() { if (!listening) { listening = true; addEventListener('deviceorientation', read); const re = () => { up = null; zero = null; }; addEventListener('orientationchange', re); screen.orientation?.addEventListener?.('change', re); } }

// The page's own permission first, ahead of time, so that the tap on "Dive in"
// can go straight to the iPhone's question.
export async function allow() {
  try { const p = await Promise.race([window.claude?.use?.('permissions'), new Promise(r => setTimeout(r, 4000))]); if (p) await p.request(['motion']); } catch { /* the sensor check below decides */ }
}
// Call inside a tap. Resolves true once the sensor is really sending.
export async function start() {
  try { const ask = window.DeviceMotionEvent?.requestPermission || window.DeviceOrientationEvent?.requestPermission; if (ask && await ask.call(window.DeviceMotionEvent?.requestPermission ? window.DeviceMotionEvent : window.DeviceOrientationEvent) !== 'granted') return on = false; }
  catch { return on = false; }
  listen(); const t = performance.now(); while (performance.now() - t < 1500) { if (performance.now() - seen < 500) return on = true; await new Promise(r => setTimeout(r, 50)); }
  return on = false;
}
export const stop = () => { on = false; };
// However you're holding it right now becomes "straight ahead"
export const center = (look = 0) => { base = look; zero = up ? pitch : null; };
export const active = () => on && up && performance.now() - seen < 1000;
// turn: -1..1 left to right; pitch: where the nose should point
export function steer() {
  const dead = 3 * D, k = Math.min(1, Math.max(0, Math.abs(roll) - dead) / (24 * D));
  return { turn: Math.sign(roll) * k ** 1.25, pitch: base + wrap(pitch - zero) * 1.5 };
}
