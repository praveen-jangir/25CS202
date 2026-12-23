const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { handleApi, hash } = require('./handler');
const { loadDb, saveDb, isBlobMode } = require('./storage');

const PORT = process.env.PORT || 3000;
const files = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css']
};
const imageTypes = {
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

async function start() {
  let adminInfo = process.env.ADMIN_PASSWORD || '';
  if (!adminInfo && !isBlobMode()) {
    adminInfo = crypto.randomBytes(5).toString('hex');
    const db = await loadDb();
    db.users = db.users.filter(u => u.name !== 'admin');
    db.users.push({ id: 'admin', name: 'admin', admin: true, pass: hash(adminInfo) });
    await saveDb(db);
  }

  http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (url.startsWith('/api/')) {
      return handleApi(req, res).catch(err => {
        console.error(err);
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end('{"error":"Server error"}');
        }
      });
    }
    const imgMatch = url.match(/^\/images\/([a-z0-9_-]+\.(svg|png|jpe?g|webp|gif))$/i);
    if (imgMatch) {
      const imgPath = path.join(__dirname, 'public', 'images', imgMatch[1]);
      if (fs.existsSync(imgPath)) {
        const ext = path.extname(imgMatch[1]).toLowerCase();
        res.writeHead(200, { 'Content-Type': imageTypes[ext] || 'application/octet-stream' });
        return fs.createReadStream(imgPath).pipe(res);
      }
    }
    const f = files[url];
    if (!f) {
      res.writeHead(404);
      return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': f[1] + '; charset=utf-8' });
    fs.createReadStream(path.join(__dirname, 'public', f[0])).pipe(res);
  }).listen(PORT, () => {
    console.log(`Open http://localhost:${PORT}`);
    if (adminInfo) console.log(`Teacher login: admin / ${adminInfo}`);
  });
}

start().catch(err => {
  console.error(err);
  process.exit(1);
});
