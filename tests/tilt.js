// Emulated iPhone: does tilting steer the right way, in portrait and landscape?
module.exports = async (p, shot) => {
  const b = p.context().browser(), { devices } = require('playwright');
  const mk = async (sensor, opts = {}) => { const c = await b.newContext({ ...devices['iPhone 13'], ...opts, deviceScaleFactor: 1 }), q = await c.newPage(); q.on('pageerror', e => console.log('PAGEERR', e.stack));
    await q.addInitScript(s => { window.__b = 50; window.__g = 0; window.__a = 0; Object.defineProperty(screen, 'orientation', { value: { get angle() { return window.__a; }, addEventListener() {} } }); window.DeviceMotionEvent ??= class {}; window.DeviceMotionEvent.requestPermission = async () => s === 'deny' ? 'denied' : 'granted'; if (s === 'ok') setInterval(() => { const e = new Event('deviceorientation'); e.beta = window.__b; e.gamma = window.__g; dispatchEvent(e); }, 16); }, sensor);
    await q.goto(p.url()); await q.waitForFunction(() => window.littleFish?.s.state === 'menu'); return q; };
  const q = await mk('ok'); await q.tap('#oTilt'); await q.waitForFunction(() => /Tilt is on/.test(document.getElementById('oNote').textContent)); console.log('tilt on:', await q.getAttribute('#oTilt', 'aria-pressed'));
  await q.evaluate(() => { littleFish.step(.05); littleFish.draw(); }); await q.screenshot({ path: process.argv[2] + '/tmenu.png' });
  await q.tap('#play'); await q.waitForTimeout(600);
  const t = (n, b, g, a, zb, zg) => q.evaluate(async ([n, b, g, a, zb, zg]) => { const w = ms => new Promise(r => setTimeout(r, ms)), L = littleFish; __a = a; __b = zb; __g = zg; await w(500); L.warp(12); document.getElementById('tPause').click(); document.getElementById('resume').click(); await w(200); const y0 = L.look.yaw; __b = b; __g = g; await w(500); for (let k = 0; k < 20; k++) L.step(.03); return `${n}: yaw ${(L.look.yaw - y0).toFixed(2)} pitch ${L.look.pitch.toFixed(2)}`; }, [n, b, g, a, zb, zg]);
  console.log(await t('portrait level (0,0)', 50, 0, 0, 50, 0)); console.log(await t('portrait right edge down (yaw -)', 50, 25, 0, 50, 0)); console.log(await t('portrait left edge down (yaw +)', 50, -25, 0, 50, 0));
  console.log(await t('portrait top away (pitch -)', 30, 0, 0, 50, 0)); console.log(await t('portrait toward you (pitch +)', 70, 0, 0, 50, 0));
  // landscape, top of phone to the left: screen faces you at 50 deg when gamma = -50
  console.log(await t('landscape level', 0, -50, 90, 0, -50)); console.log(await t('landscape left side down (yaw +)', -20, -50, 90, 0, -50)); console.log(await t('landscape right side down (yaw -)', 20, -50, 90, 0, -50)); console.log(await t('other landscape, right side down (yaw -)', -20, 50, 270, 0, 50)); console.log(await t('landscape top away (pitch -)', 0, -30, 90, 0, -50));
  await q.evaluate(() => { __a = 0; __b = 50; __g = 0; littleFish.warp(150); littleFish.step(.05); littleFish.draw(); }); await q.screenshot({ path: process.argv[2] + '/tplay.png' });
  for (const s of ['deny', 'silent']) { const r = await mk(s); await r.tap('#oTilt'); await r.waitForFunction(() => /isn't available/.test(document.getElementById('oNote').textContent)); await r.tap('#play'); await r.waitForTimeout(200); console.log(s, '-> off:', await r.getAttribute('#oTilt', 'aria-pressed'), await r.evaluate(() => littleFish.s.state)); }
  const l = await mk('ok', { viewport: { width: 750, height: 342 } }); await l.evaluate(() => { littleFish.step(.05); littleFish.draw(); }); await l.screenshot({ path: process.argv[2] + '/tland.png' });
};
