import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { runFunction } from '../node_modules/@tgcloud/cli/src/api/endpoints.js';
import { loadCredentials } from '../node_modules/@tgcloud/cli/src/core/credentials.js';

const PORT = Number(process.env.PORT || 8080);
const WEB_DIR = path.resolve('web');
const TGCLOUD_DIR = path.resolve('tgcloud');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

function getToken() {
  if (process.env.TGCLOUD_TOKEN) return process.env.TGCLOUD_TOKEN;
  const creds = loadCredentials();
  if (creds?.token) return creds.token;
  throw new Error('Missing TGCLOUD_TOKEN. Set $env:TGCLOUD_TOKEN or run "npx tgcloud login".');
}

function collectSources(dir = TGCLOUD_DIR, base = TGCLOUD_DIR) {
  const sources = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(sources, collectSources(full, base));
    } else if (entry.name.endsWith('.js')) {
      const mod = path.relative(base, full).replaceAll('\\', '/').replace(/\.js$/, '');
      sources[mod] = fs.readFileSync(full, 'utf8');
    }
  }
  return sources;
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

async function handleApi(req, res, endpointName) {
  try {
    const token = getToken();
    const body = await readJsonBody(req);
    const targetId = Number(body.telegramUserId || 1123135015);
    const sources = collectSources();

    const response = await runFunction(token, `endpoints/${endpointName}`, sources, body, {
      initData: {
        user: {
          id: Number.isSafeInteger(targetId) && targetId > 0 ? targetId : 1123135015,
          first_name: 'Web User',
        },
      },
    });

    if (response?.error) {
      const err = response.error;
      const errMsg = typeof err === 'string' ? err : err.description || err.message || 'Endpoint error';
      const parameters = typeof err === 'object' && err.parameters ? { ...err.parameters } : {};
      if (errMsg.includes('PIN required')) {
        parameters.code = 'PIN_REQUIRED';
        parameters.targetUserId = targetId;
      } else if (errMsg.includes('Incorrect PIN')) {
        parameters.code = 'INVALID_PIN';
        parameters.targetUserId = targetId;
      }
      const status =
        parameters.code === 'PIN_REQUIRED' || parameters.code === 'INVALID_PIN' || err?.type === 'ENDPOINT_ERROR'
          ? 400
          : 500;
      sendJson(res, status, {
        error: errMsg,
        parameters,
      });
      return;
    }

    sendJson(res, 200, response?.result ?? response);
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'POST' && url.pathname === '/api/getMyMedia') {
    await handleApi(req, res, 'getMyMedia');
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/setPin') {
    await handleApi(req, res, 'setPin');
    return;
  }

  if ((req.method === 'POST' || req.method === 'GET') && url.pathname === '/api/getPublicFeed') {
    await handleApi(req, res, 'getPublicFeed');
    return;
  }

  const relPath = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const filePath = path.resolve(WEB_DIR, relPath);
  if (!filePath.startsWith(WEB_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath);
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Local Media Cloud web + API running at http://localhost:${PORT}`);
});
