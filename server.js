const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const PORT = Number(process.env.PORT) || 3000;

function createInitialState() {
  return {
    home: { name: 'TIM A', score: 0, fouls: 0, color: '#ef4444' },
    away: { name: 'TIM B', score: 0, fouls: 0, color: '#3b82f6' },
    period: 'BABAK 1',
    durationMs: 20 * 60 * 1000,
    remainingMs: 20 * 60 * 1000,
    running: false,
    runningSince: null,
  };
}

function getRemainingMs(state, now = Date.now()) {
  if (!state.running || state.runningSince == null) return state.remainingMs;
  return Math.max(0, state.remainingMs - (now - state.runningSince));
}

function toPublicState(state, now = Date.now()) {
  const remainingMs = getRemainingMs(state, now);
  return {
    home: state.home,
    away: state.away,
    period: state.period,
    durationMs: state.durationMs,
    remainingMs,
    running: state.running && remainingMs > 0,
  };
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function applyAction(state, body, now = Date.now()) {
  const { type } = body || {};
  const side = body?.side === 'away' ? 'away' : 'home';

  switch (type) {
    case 'score': {
      const delta = Number(body.delta) || 0;
      state[side].score = clamp(state[side].score + delta, 0, 99);
      break;
    }
    case 'foul': {
      const delta = Number(body.delta) || 0;
      state[side].fouls = clamp(state[side].fouls + delta, 0, 9);
      break;
    }
    case 'reset_fouls': {
      state.home.fouls = 0;
      state.away.fouls = 0;
      break;
    }
    case 'team': {
      if (typeof body.name === 'string') {
        const clean = body.name.trim().slice(0, 14);
        if (clean) state[side].name = clean.toUpperCase();
      }
      if (typeof body.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(body.color)) {
        state[side].color = body.color;
      }
      break;
    }
    case 'period': {
      if (typeof body.value === 'string' && body.value.trim()) {
        state.period = body.value.trim().slice(0, 12).toUpperCase();
      }
      break;
    }
    case 'timer_toggle': {
      if (state.running) {
        state.remainingMs = getRemainingMs(state, now);
        state.running = false;
        state.runningSince = null;
      } else if (state.remainingMs > 0) {
        state.running = true;
        state.runningSince = now;
      }
      break;
    }
    case 'timer_adjust': {
      const deltaMs = (Number(body.deltaSec) || 0) * 1000;
      const cur = getRemainingMs(state, now);
      state.remainingMs = clamp(cur + deltaMs, 0, 99 * 60 * 1000);
      if (state.running) state.runningSince = now;
      if (state.remainingMs === 0) {
        state.running = false;
        state.runningSince = null;
      }
      break;
    }
    case 'timer_set': {
      const sec = clamp(Number(body.seconds) || 0, 0, 99 * 60);
      state.durationMs = sec * 1000;
      state.remainingMs = sec * 1000;
      state.running = false;
      state.runningSince = null;
      break;
    }
    case 'timer_reset': {
      state.remainingMs = state.durationMs;
      state.running = false;
      state.runningSince = null;
      break;
    }
    case 'swap': {
      const tmp = state.home;
      state.home = state.away;
      state.away = tmp;
      break;
    }
    case 'reset_match': {
      const { home, away, durationMs } = state;
      state.home = { ...home, score: 0, fouls: 0 };
      state.away = { ...away, score: 0, fouls: 0 };
      state.period = 'BABAK 1';
      state.remainingMs = durationMs;
      state.running = false;
      state.runningSince = null;
      break;
    }
    default:
      return false;
  }
  return true;
}

function createServer() {
  // shortcut: state is in-memory only; persist to a JSON file if crash recovery is needed
  const state = createInitialState();
  const clients = new Set();

  function broadcast() {
    const payload = `data: ${JSON.stringify(toPublicState(state))}\n\n`;
    for (const res of clients) {
      res.write(payload);
    }
  }

  function serveHtml(res, filename) {
    const filePath = path.join(__dirname, filename);
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Internal server error');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  }

  return http.createServer((req, res) => {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/control')) {
      return serveHtml(res, 'control.html');
    }
    if (req.method === 'GET' && url.pathname === '/overlay') {
      return serveHtml(res, 'overlay.html');
    }
    if (req.method === 'GET' && url.pathname === '/state') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(toPublicState(state)));
    }
    if (req.method === 'GET' && url.pathname === '/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`data: ${JSON.stringify(toPublicState(state))}\n\n`);
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/action') {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
        if (raw.length > 4096) req.destroy();
      });
      req.on('end', () => {
        try {
          const body = JSON.parse(raw || '{}');
          if (!applyAction(state, body)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ error: 'Unknown action' }));
          }
          broadcast();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(toPublicState(state)));
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid JSON' }));
        }
      });
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });
}

function getLanIp() {
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const iface of ifaces || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return null;
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, '0.0.0.0', () => {
    const lan = getLanIp();
    console.log('\n=== FUTSAL SCOREBOARD OVERLAY ===');
    console.log(`Overlay (OBS / TikTok LIVE Studio): http://localhost:${PORT}/overlay`);
    console.log(`Control Panel (Laptop)            : http://localhost:${PORT}`);
    if (lan) {
      console.log(`Control Panel (HP di WiFi sama)   : http://${lan}:${PORT}`);
    }
    console.log('Tekan Ctrl+C untuk berhenti.\n');
  });
}

module.exports = { createInitialState, applyAction, toPublicState, createServer };
