const crypto = require('crypto');
const { validHtml, validCss, validJs } = require('./syntax');
const { loadDb, saveDb } = require('./storage');

const LOCAL_SECRET = crypto.randomBytes(32).toString('hex');
const getSecret = () => process.env.SESSION_SECRET || process.env.ADMIN_PASSWORD || LOCAL_SECRET;

const id = () => crypto.randomBytes(12).toString('hex');
const hash = (p, s = id()) => s + ':' + crypto.scryptSync(p, s, 32).toString('hex');
const okPass = (p, h) => {
  const parts = String(h || '').split(':');
  if (parts.length !== 2) return false;
  const computed = hash(p, parts[0]);
  return computed.length === h.length && crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(h));
};
const sameText = (a, b) => {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
};

function signSession(userId) {
  const payload = Buffer.from(JSON.stringify({ id: userId, exp: Date.now() + 7 * 86400e3 })).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySession(token) {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', getSecret()).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || !data.id || !(data.exp > Date.now())) return null;
    return data;
  } catch {
    return null;
  }
}

const strip = s => s.replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').toLowerCase().replace(/\s+/g, '');

function grade(task, code) {
  const syntax = { html: validHtml(code.html), css: validCss(code.css), js: validJs(code.js) };
  const syntaxErrors = ['html', 'css', 'js'].filter(f => !syntax[f].ok).map(f => `${f}: ${syntax[f].error}`);
  let got = 0, max = 0;
  const missed = [];
  for (const c of task.checks) {
    max += c.points;
    if (syntax[c.file].ok && strip(code[c.file]).includes(strip(c.text))) got += c.points;
    else missed.push(c.file + ': ' + c.text);
  }
  return { score: max ? Math.round((got / max) * 100) : 0, missed, syntaxErrors };
}

const board = db => db.users.filter(u => !u.admin).map(u => {
  const s = db.subs.filter(x => x.user === u.id);
  return { id: u.id, name: u.name, total: s.reduce((a, x) => a + x.score, 0), done: s.length, last: Math.max(0, ...s.map(x => x.at)) };
}).sort((a, b) => b.total - a.total || a.last - b.last).map((r, i) => ({ ...r, rank: i + 1 }));

async function readBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return req.body ? JSON.parse(req.body) : {};
    return req.body || {};
  }
  let raw = '';
  for await (const d of req) {
    raw += d;
    if (raw.length > 300000) throw Object.assign(Error('Files are too large'), { status: 413 });
  }
  return raw ? JSON.parse(raw) : {};
}

function getRoute(req) {
  if (req.query && req.query.route) return '/api/' + String(req.query.route).replace(/^\/+/, '');
  const rawUrl = (req.url || '/').split('?')[0];
  const qs = (req.url || '').split('?')[1];
  if (qs) {
    const p = new URLSearchParams(qs).get('route');
    if (p) return '/api/' + p.replace(/^\/+/, '');
  }
  return rawUrl;
}

async function handleApi(req, res) {
  const send = (o, c = 200, h = {}) => {
    res.writeHead(c, { 'Content-Type': 'application/json', ...h });
    res.end(JSON.stringify(o));
  };
  const url = getRoute(req);
  const secure = req.headers['x-forwarded-proto'] === 'https' || Boolean(process.env.VERCEL);
  const cookieAttrs = `HttpOnly; SameSite=Strict; Path=/${secure ? '; Secure' : ''}`;

  if (url === '/api/logout') {
    return send({ ok: true }, 200, { 'Set-Cookie': `sid=; Max-Age=0; ${cookieAttrs}` });
  }

  if (req.method === 'POST' && !String(req.headers['content-type'] || '').includes('application/json')) {
    return send({ error: 'Bad request' }, 400);
  }
  let b = {};
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    try {
      b = await readBody(req);
    } catch (err) {
      return send({ error: err.status === 413 ? err.message : 'Invalid JSON' }, err.status || 400);
    }
  }

  const sidToken = (req.headers.cookie || '').match(/(?:^|;\s*)sid=([^;]+)/)?.[1];
  const session = verifySession(sidToken);

  const db = await loadDb();
  const me = session
    ? (session.id === 'admin' && process.env.ADMIN_PASSWORD
      ? { id: 'admin', name: 'admin', admin: true }
      : db.users.find(u => u.id === session.id))
    : null;

  if (url === '/api/login' || url === '/api/register') {
    const name = String(b.regNo ?? b.name ?? '').trim().toLowerCase(), pass = String(b.pass || '');
    let u = db.users.find(x => x.name === name);
    if (url === '/api/register') {
      if (name === 'admin' || !/^[a-z0-9_./-]{2,30}$/.test(name) || pass.length < 6) {
        return send({ error: 'Registration number needs 2–30 characters (letters, numbers, -, _, ., /), and password needs at least 6 characters' }, 400);
      }
      if (u) return send({ error: 'That registration number is already registered' }, 400);
      u = { id: id(), name, pass: hash(pass) };
      db.users.push(u);
      await saveDb(db);
    } else if (name === 'admin' && process.env.ADMIN_PASSWORD) {
      if (!sameText(pass, process.env.ADMIN_PASSWORD)) return send({ error: 'Wrong registration number or password' }, 401);
      u = { id: 'admin', name: 'admin', admin: true };
    } else if (name === 'admin' && process.env.VERCEL) {
      return send({ error: 'ADMIN_PASSWORD environment variable is not configured' }, 500);
    } else if (!u || !okPass(pass, u.pass)) {
      return send({ error: 'Wrong registration number or password' }, 401);
    }
    const token = signSession(u.id);
    return send({ ok: true }, 200, { 'Set-Cookie': `sid=${token}; Max-Age=604800; ${cookieAttrs}` });
  }

  if (!me) return send({ error: 'Please log in' }, 401);

  if (url === '/api/state') {
    const names = Object.fromEntries(db.users.map(u => [u.id, u.name]));
    return send({
      me: { id: me.id, name: me.name, admin: !!me.admin },
      board: board(db),
      tasks: db.tasks.map(t => (me.admin ? t : { id: t.id, title: t.title, desc: t.desc })),
      subs: db.subs.filter(s => me.admin || s.user === me.id).map(s => ({ ...s, name: names[s.user] })),
      materials: db.materials || []
    });
  }

  if (url === '/api/submit' && !me.admin) {
    const task = db.tasks.find(t => t.id === b.task);
    if (!task) return send({ error: 'Task not found' }, 404);
    const code = { html: String(b.html || ''), css: String(b.css || ''), js: String(b.js || '') };
    const r = grade(task, code);
    let s = db.subs.find(x => x.user === me.id && x.task === task.id);
    if (!s) {
      s = { user: me.id, task: task.id, score: -1, tries: 0 };
      db.subs.push(s);
    }
    s.tries++;
    if (!s.locked && r.score > s.score) Object.assign(s, { score: r.score, code, at: Date.now() });
    await saveDb(db);
    return send({ ...r, best: s.score });
  }

  if (!me.admin) return send({ error: 'Teacher only' }, 403);

  if (url === '/api/task' || url === '/api/edit-task') {
    const title = String(b.title || '').trim();
    const desc = String(b.desc || '');
    const checks = (b.checks || []).filter(c => ['html', 'css', 'js'].includes(c.file) && c.text && c.points > 0);
    if (!title || !checks.length) return send({ error: 'Add a title and at least one valid check' }, 400);
    if (url === '/api/task') {
      db.tasks.push({ id: id(), title, desc, checks });
    } else {
      const task = db.tasks.find(t => t.id === b.id);
      if (!task) return send({ error: 'Task not found' }, 404);
      Object.assign(task, { title, desc, checks });
    }
  } else if (url === '/api/delete') {
    db.tasks = db.tasks.filter(t => t.id !== b.id);
    db.subs = db.subs.filter(s => s.task !== b.id);
  } else if (url === '/api/delete-sub') {
    const before = db.subs.length;
    db.subs = db.subs.filter(s => !(s.user === b.user && s.task === b.task));
    if (db.subs.length === before) return send({ error: 'Submission not found' }, 404);
  } else if (url === '/api/score') {
    const s = db.subs.find(x => x.user === b.user && x.task === b.task), n = Number(b.score);
    if (!s || !(n >= 0 && n <= 100)) return send({ error: 'Score must be 0–100' }, 400);
    s.score = n;
    s.locked = true;
  } else if (url === '/api/material' || url === '/api/edit-material') {
    const title = String(b.title || '').trim();
    const topic = String(b.topic || 'General').trim() || 'General';
    const notes = String(b.notes || '').trim();
    const rawUrl = String(b.url || '').trim();
    if (rawUrl && !/^https?:\/\/\S+$/i.test(rawUrl)) {
      return send({ error: 'Resource link must start with http:// or https://' }, 400);
    }
    if (!title || (!notes && !rawUrl)) {
      return send({ error: 'Add a title and either study notes or a resource link' }, 400);
    }
    if (!Array.isArray(db.materials)) db.materials = [];
    if (url === '/api/material') {
      db.materials.unshift({ id: id(), title, topic, url: rawUrl, notes, at: Date.now() });
    } else {
      const m = db.materials.find(x => x.id === b.id);
      if (!m) return send({ error: 'Study material not found' }, 404);
      Object.assign(m, { title, topic, url: rawUrl, notes, at: Date.now() });
    }
  } else if (url === '/api/delete-material') {
    if (!Array.isArray(db.materials)) db.materials = [];
    const before = db.materials.length;
    db.materials = db.materials.filter(m => m.id !== b.id);
    if (db.materials.length === before) return send({ error: 'Study material not found' }, 404);
  } else {
    return send({ error: 'Not found' }, 404);
  }

  await saveDb(db);
  return send({ ok: true });
}

module.exports = { handleApi, hash, grade };
