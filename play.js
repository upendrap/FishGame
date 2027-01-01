// Serves the game on this computer: npm start, then open the address it prints
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, 'game'), port = process.env.PORT || 8080;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
http.createServer((req, res) => {
  let file; try { file = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html')); } catch { res.writeHead(400); return res.end(); }
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => { res.writeHead(err ? 404 : 200, { 'content-type': types[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' }); res.end(err ? 'Not found' : data); });
}).listen(port, '127.0.0.1', () => console.log(`Little fish, big sea: http://localhost:${port}`));
