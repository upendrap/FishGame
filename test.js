const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), P = require('path');
const out = process.argv[2], what = process.argv[3] || 'shots';
const srv = http.createServer((q, r) => { const f = P.join(__dirname, 'game', q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': f.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(d); }); }).listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1100, height: 640 } });
  p.on('console', m => ['error', 'warning'].includes(m.type()) && !/GPU stall|ERR_|fonts/.test(m.text()) && console.log('CONSOLE', m.text().slice(0, 900))); p.on('pageerror', e => console.log('PAGEERR', e.stack));
  const t0 = Date.now(); await p.goto(`http://localhost:${srv.address().port}/?manual`, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.littleFish?.s.state === 'menu', null, { timeout: 90000 }); console.log('loaded ms', Date.now() - t0);
  const shot = async (n, f) => { await p.evaluate(f); await p.evaluate(() => { littleFish.draw(); littleFish.draw(); }); await p.screenshot({ path: `${out}/${n}.png`, timeout: 60000 }); };
  await require('./tests/' + what)(p, shot); await b.close(); srv.close();
});
