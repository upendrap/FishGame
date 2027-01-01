// A simple bot swims each course run using the real physics, without drawing
module.exports = async p => {
  for (const o of [{ name: 'steady', dash: 0 }, { name: 'dashing', dash: 1 }, { name: 'easy mode', easy: 1 }]) console.log(o.name, JSON.stringify(await p.evaluate(o => {
    const L = littleFish; if (o.easy) document.getElementById('oEasy').click(); L.play(true); let stuck = 0, lastI = 0, maxStuck = 0;
    for (let k = 0; k < 9000 && L.s.state === 'play'; k++) {
      const i = L.s.idx, q = L.path[Math.min(1000, i + 11)], x = q.x - L.pos.x, y = q.y - L.pos.y, z = q.z - L.pos.z;
      L.look.yaw = Math.atan2(-x, -z); L.look.pitch = Math.atan2(y, Math.hypot(x, z)); if (!o.easy) L.keys.KeyW = true; if (o.dash && k % 20 === 0) L.dash();
      L.step(1 / 30); if (L.s.idx > lastI) { lastI = L.s.idx; stuck = 0; } else maxStuck = Math.max(maxStuck, ++stuck);
    }
    const g = { ...L.s, maxStuckSec: maxStuck / 30, text: document.getElementById('won').innerText.replace(/\n+/g, ' | ') }; if (o.easy) document.getElementById('pEasy').click(); return g;
  }, o)));
  // every coin and secret must be reachable: not inside a rock
  console.log(JSON.stringify(await p.evaluate(() => { const W = littleFish.W(), bad = a => a.filter(c => W.solids.some(s => s.p.distanceTo(c) < s.r - .9)).length; return { coins: W.coins.length, coinsInRock: bad(W.coins.map(c => c.base)), secretsInRock: bad(W.secrets.map(c => c.p)), powersInRock: bad(W.powers.map(c => c.base)), pathBlocked: W.solids.filter(s => littleFish.path.some(q => q.distanceTo(s.p) < s.r + 2)).length }; })));
};
