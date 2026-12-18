const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data.json');
const BLOB_KEY = 'codeclass/data.json';

function defaultDb() {
  return {
    users: [],
    tasks: [
      {
        id: 't1',
        title: 'My first page',
        desc: 'Make a heading and a button. Link style.css and script.js. Clicking the button should change the heading.',
        checks: [
          { file: 'html', text: '<h1', points: 20 },
          { file: 'html', text: '<button', points: 20 },
          { file: 'html', text: 'style.css', points: 15 },
          { file: 'html', text: 'script.js', points: 15 },
          { file: 'css', text: 'color', points: 10 },
          { file: 'js', text: 'addEventListener', points: 20 }
        ]
      }
    ],
    subs: [],
    materials: []
  };
}

function isBlobMode() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

async function loadDb() {
  if (!isBlobMode()) {
    return fs.existsSync(DB_PATH)
      ? JSON.parse(fs.readFileSync(DB_PATH, 'utf8'))
      : defaultDb();
  }
  const { get, put } = require('@vercel/blob');
  try {
    const res = await get(BLOB_KEY, { access: 'private', useCache: false });
    if (res && res.statusCode === 200) {
      const text = await new Response(res.stream).text();
      return JSON.parse(text);
    }
  } catch (err) {
    if (err && err.name !== 'BlobNotFoundError' && err.statusCode !== 404) {
      throw err;
    }
  }
  const initial = fs.existsSync(DB_PATH)
    ? JSON.parse(fs.readFileSync(DB_PATH, 'utf8'))
    : defaultDb();
  await put(BLOB_KEY, JSON.stringify(initial, null, 1), {
    access: 'private',
    allowOverwrite: true,
    addRandomSuffix: false,
    contentType: 'application/json'
  });
  return initial;
}

async function saveDb(db) {
  const payload = JSON.stringify(db, null, 1);
  if (!isBlobMode()) {
    if (process.env.VERCEL) {
      throw Error('Blob storage is not connected (BLOB_READ_WRITE_TOKEN is missing)');
    }
    fs.writeFileSync(DB_PATH + '.tmp', payload);
    fs.renameSync(DB_PATH + '.tmp', DB_PATH);
    return;
  }
  const { put } = require('@vercel/blob');
  await put(BLOB_KEY, payload, {
    access: 'private',
    allowOverwrite: true,
    addRandomSuffix: false,
    contentType: 'application/json'
  });
}

module.exports = { loadDb, saveDb, isBlobMode };
