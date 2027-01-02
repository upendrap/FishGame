// The phone version: pictures along the trail (landscape iPhone), plus triangles and draw calls per frame
module.exports = async p => {
  const c = await p.context().browser().newContext({ viewport: { width: 874, height: 402 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }), q = await c.newPage(); q.on('pageerror', e => console.log('PAGEERR', e.stack)); q.on('console', m => /error|warn/.test(m.type()) && console.log('CONSOLE', m.text().slice(0, 600)));
  await q.addInitScript(() => { const g = WebGL2RenderingContext.prototype; window.N = { t: 0, c: 0 }; for (const [k, a, i] of [['drawElements', 1], ['drawArrays', 2], ['drawElementsInstanced', 1, 4], ['drawArraysInstanced', 2, 3]]) { const f = g[k]; g[k] = function (...x) { N.c++; N.t += x[a] / 3 * (i ? x[i] : 1); return f.apply(this, x); }; } });
  await q.goto(p.url()); await q.waitForFunction(() => window.littleFish?.s.state === 'menu');
  for (const i of (process.env.SPOTS || '30,140,330,600,840').split(',').map(Number)) {
    console.log(i, await q.evaluate(([i, trim]) => { const L = littleFish; L.play(true); if (trim) L.W().trim?.(1); L.warp(i); for (let k = 0; k < 12; k++) { L.step(.03); } L.draw(); L.draw(); N.t = N.c = 0; const a = performance.now(); for (let k = 0; k < 2; k++) L.draw(); const g = L.post.r.getContext(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); return JSON.stringify({ tris: (N.t / 2e6).toFixed(2) + 'M', calls: N.c / 2, ms: Math.round((performance.now() - a) / 2), px: L.post.main.width + 'x' + L.post.main.height, gl: g.getError() }); }, [i, +process.env.TRIM || 0]));
    await q.screenshot({ path: `${process.argv[2]}/ph${process.env.TAG || ''}${i}.png`, scale: 'css' });
  }
};
