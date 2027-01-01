// Watch one patch of grass over time as (1) the player and (2) other fish go by
module.exports = async (p, shot) => { await p.setViewportSize({ width: 320, height: 190 }); await p.waitForTimeout(200);
  const r = await p.evaluate(() => { const L = littleFish, half = h => { const s = h >> 15 ? -1 : 1, e = h >> 10 & 31, f = h & 1023; return e ? s * 2 ** (e - 15) * (1 + f / 1024) : s * 2 ** -14 * f / 1024; };
    const read = (x, z) => { const k = L.post.wk, R = k.a.width, b = new Uint16Array(4), c = v => Math.max(0, Math.min(R - 1, Math.floor((v / 90 + .5) * R))); L.post.r.readRenderTargetPixels(k.a, c(x - k.x), c(z - k.z), 1, 1, b); return Math.hypot(half(b[0]), half(b[1])); };
    L.play(true); L.warp(200); for (let i = 0; i < 20; i++) { L.step(1 / 30); L.wake(); }
    const at = { x: L.pos.x + 1.6, z: L.pos.z - 10 }, me = []; for (let i = 0; i < 110; i++) { L.look.yaw = 0; L.look.pitch = 0; L.keys.KeyW = i < 50; L.step(1 / 30); L.wake(); me.push(read(at.x, at.z)); }
    L.keys.KeyW = false; const s = L.W().schools.slice().sort((a, b) => Math.hypot(a.c.x - L.pos.x, a.c.z - L.pos.z) - Math.hypot(b.c.x - L.pos.x, b.c.z - L.pos.z))[0]; L.pos.set(s.c.x, s.c.y, s.c.z + 24); L.look.yaw = L.look.sy = 0; for (let i = 0; i < 6; i++) { L.step(1 / 30); L.wake(); }
    const q = { ...s.f[0].at }, fish = []; for (let i = 0; i < 150; i++) { L.step(1 / 30); L.wake(); fish.push(read(q.x, q.z)); }
    const jump = a => Math.max(...a.slice(1).map((v, i) => Math.abs(v - a[i]))), f = a => a.filter((_, i) => i % 7 === 0).map(v => v.toFixed(1)).join(' ');
    return { playerPasses: f(me), fishPass: f(fish), biggestStepPerFrame: [jump(me).toFixed(2), jump(fish).toFixed(2)], nan: [...me, ...fish].some(v => !isFinite(v)) }; }); console.log(JSON.stringify(r, null, 1)); };
