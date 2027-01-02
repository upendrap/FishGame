// Phone auto-speed: what happens on a slow, an ideal and a borderline phone; then sketch look and School run on a phone
module.exports = async p => {
  const mk = async () => { const c = await p.context().browser().newContext({ viewport: { width: 874, height: 402 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true }), q = await c.newPage(); q.on('pageerror', e => console.log('PAGEERR', e.stack)); await q.goto(p.url()); await q.waitForFunction(() => window.littleFish?.s.state === 'menu'); return q; };
  const q = await mk();
  console.log(await q.evaluate(() => { const L = littleFish, run = (ms, sec) => { for (let t = 0; t < sec; t += ms / 1000) L.pace(ms / 1000); return [+L.s.scale.toFixed(2), L.W().trimmed]; }; L.play(true); for (let i = 0; i < 90; i++) L.pace(.016); return JSON.stringify({ hiccup: run(200, .4), smooth6s: run(16.7, 7), smooth60s: run(16.7, 60), then25fps_2s: run(40, 1), then25fps_more: run(40, 1), long: run(40, 20), backTo60: run(16.7, 60) }); }));
  const r = await mk(); await r.evaluate(() => { const L = littleFish; L.herdMode(); L.warp(132); for (let i = 0; i < 20; i++) L.step(.03); L.draw(); }); await r.screenshot({ path: process.argv[2] + '/phherd.png', scale: 'css' });
  await r.evaluate(() => { document.getElementById('pSketch')?.click(); littleFish.draw(); }); await r.screenshot({ path: process.argv[2] + '/phsketch.png', scale: 'css' });
};
