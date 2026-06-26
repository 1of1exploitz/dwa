const http = require('http');
const url = require('url');
const fs = require('fs');
const path = require('path');
const fetch = globalThis.fetch ?? require('undici').fetch;

const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'db.json');
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

function loadDatabase() {
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const db = JSON.parse(raw);
    return {
      allowedUserIds: Array.isArray(db.allowedUserIds) ? db.allowedUserIds : [],
      scriptQueue: db.scriptQueue && typeof db.scriptQueue === 'object' ? db.scriptQueue : {},
      keys: Array.isArray(db.keys) ? db.keys : [],
    };
  } catch (err) {
    return { allowedUserIds: [], scriptQueue: {}, keys: [] };
  }
}

function saveDatabase(db) {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
}

function generateRandomKey() {
  const seed = () => Math.random().toString(36).substring(2, 10).toUpperCase();
  return `DIVINE-${seed()}-${seed()}`;
}

function ensureInitialKeys() {
  const db = loadDatabase();
  if (!db.keys.length) {
    db.keys.push({
      key: 'DIVINE-TEST-0001',
      redeemed: false,
      createdAt: new Date().toISOString(),
      redeemedAt: null,
    });
    saveDatabase(db);
  }
}

ensureInitialKeys();

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
    });
    req.on('end', () => {
      if (!body) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

async function resolveRobloxUsername(username) {
  const trimmed = String(username || '').trim();
  if (!trimmed) return null;

  try {
    const response = await fetch('https://users.roblox.com/v1/usernames/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usernames: [trimmed], excludeBannedUsers: false }),
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    return Array.isArray(data.data) && data.data.length > 0 ? Number(data.data[0].id) : null;
  } catch (err) {
    return null;
  }
}

const server = http.createServer((req, res) => {
  const parsed = url.parse(req.url, true);
  const db = loadDatabase();
  const sendCorsHeaders = () => {
    res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  };
  const respondJson = (status, payload) => {
    sendCorsHeaders();
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  };

  if (req.method === 'OPTIONS') {
    sendCorsHeaders();
    res.writeHead(204);
    res.end();
    return;
  }

  const checkUserPaths = ['/check-user', '/checkUser', '/checkuser'];

  if (req.method === 'GET' && parsed.pathname === '/keys/validate') {
    const key = parsed.query.key ? String(parsed.query.key).trim() : null;
    const found = db.keys.find((entry) => entry.key === key && entry.redeemed === true);
    respondJson(200, { valid: Boolean(found), key });
    return;
  }

  if (req.method === 'POST' && parsed.pathname === '/keys/purchase') {
    try {
      const newKey = generateRandomKey();
      db.keys.push({
        key: newKey,
        redeemed: false,
        createdAt: new Date().toISOString(),
        redeemedAt: null,
      });
      saveDatabase(db);
      respondJson(200, { success: true, key: newKey, price: 5, message: 'Buy completed. Redeem the key to enable access.' });
    } catch (err) {
      respondJson(500, { error: 'Failed to generate key.' });
    }
    return;
  }

  if (req.method === 'POST' && parsed.pathname === '/keys/redeem') {
    try {
      const body = await parseJsonBody(req);
      const key = typeof body.key === 'string' ? body.key.trim() : null;
      if (!key) {
        respondJson(400, { error: 'Missing key in request body.' });
        return;
      }

      const found = db.keys.find((entry) => entry.key === key);
      if (!found) {
        respondJson(404, { error: 'Key not found.' });
        return;
      }

      if (found.redeemed) {
        respondJson(403, { error: 'Key has already been redeemed.' });
        return;
      }

      found.redeemed = true;
      found.redeemedAt = new Date().toISOString();
      saveDatabase(db);
      respondJson(200, { success: true, key });
    } catch (err) {
      respondJson(400, { error: 'Invalid JSON body.' });
    }
    return;
  }

  if (req.method === 'GET' && parsed.pathname === '/allowed-users') {
    respondJson(200, db);
    return;
  }

  if (req.method === 'POST' && parsed.pathname === '/allowed-users') {
    try {
      const body = await parseJsonBody(req);
      let userId = typeof body.userId === 'number' ? body.userId : null;
      const username = typeof body.username === 'string' ? body.username.trim() : null;

      if (!userId && username) {
        userId = await resolveRobloxUsername(username);
        if (!userId) {
          respondJson(400, { error: 'Roblox username not found or invalid.' });
          return;
        }
      }

      if (!Number.isFinite(userId) || userId <= 0) {
        respondJson(400, { error: 'Invalid body, expected { userId: number } or { username: string }' });
        return;
      }

      if (!db.allowedUserIds.includes(userId)) {
        db.allowedUserIds.push(userId);
        saveDatabase(db);
      }

      respondJson(200, { success: true, allowedUserIds: db.allowedUserIds, userId });
    } catch (err) {
      respondJson(400, { error: 'Invalid JSON body.' });
    }
    return;
  }

  if (req.method === 'POST' && parsed.pathname === '/script-queue') {
    try {
      const body = await parseJsonBody(req);
      let userId = typeof body.userId === 'number' ? body.userId : null;
      const username = typeof body.username === 'string' ? body.username.trim() : null;
      const script = typeof body.script === 'string' ? body.script : null;

      if (!userId && username) {
        userId = await resolveRobloxUsername(username);
      }

      if (!Number.isFinite(userId) || userId <= 0 || !script) {
        respondJson(400, { error: 'Invalid body, expected { userId: number, script: string } or { username: string, script: string }' });
        return;
      }

      if (!db.allowedUserIds.includes(userId)) {
        respondJson(403, { error: 'User is not whitelisted.' });
        return;
      }

      db.scriptQueue[userId] = db.scriptQueue[userId] || [];
      db.scriptQueue[userId].push({ script, createdAt: new Date().toISOString() });
      saveDatabase(db);

      respondJson(200, { success: true, queued: true, userId, queueLength: db.scriptQueue[userId].length });
    } catch (err) {
      respondJson(400, { error: 'Invalid JSON body.' });
    }
    return;
  }

  if (req.method === 'GET' && parsed.pathname === '/script-queue') {
    const userId = parsed.query.userId ? Number(parsed.query.userId) : null;
    if (!Number.isFinite(userId) || userId <= 0) {
      respondJson(400, { error: 'Missing or invalid userId query parameter.' });
      return;
    }

    const queue = Array.isArray(db.scriptQueue[userId]) ? db.scriptQueue[userId] : [];
    respondJson(200, { success: true, userId, queue });
    return;
  }

  if (req.method === 'DELETE' && parsed.pathname.startsWith('/allowed-users/')) {
    const idText = parsed.pathname.split('/').pop();
    const userId = Number(idText);
    if (Number.isNaN(userId)) {
      respondJson(400, { error: 'Invalid user id' });
      return;
    }
    db.allowedUserIds = db.allowedUserIds.filter(id => id !== userId);
    saveDatabase(db);
    respondJson(200, { success: true, allowedUserIds: db.allowedUserIds });
    return;
  }

  if (req.method === 'GET' && parsed.pathname === '/') {
    sendCorsHeaders();
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Roblox API is running. Use GET /check-user?userId=... or POST /allowed-users');
    return;
  }

  respondJson(404, { error: 'Not found' });
});

server.listen(PORT, () => {
  console.log(`Roblox API listening on http://localhost:${PORT}`);
});
