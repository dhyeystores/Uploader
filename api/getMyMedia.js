import fs from 'node:fs';
import path from 'node:path';

const TGCLOUD_DIR = path.resolve(process.cwd(), 'tgcloud');

function extractAppId(token) {
  const parts = String(token || '').split(':');
  if (parts.length !== 2 || !/^app\d+$/.test(parts[0])) {
    throw new Error('Invalid TGCLOUD_TOKEN format. Expected "app<id>:<secret>".');
  }
  return parts[0];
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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  const token = process.env.TGCLOUD_TOKEN;
  if (!token) {
    res.status(500).json({ error: 'Server missing TGCLOUD_TOKEN environment variable.' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const targetId = Number(body.telegramUserId);
    if (!Number.isSafeInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Please provide a valid Telegram User ID.' });
      return;
    }

    const appId = extractAppId(token);
    const sources = collectSources();

    const upstream = await fetch(`https://cloud.telegram.org/${appId}/manage/run`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        module: 'endpoints/getMyMedia',
        sources,
        args: body,
        ctx: {
          initData: {
            user: {
              id: targetId,
              first_name: 'Web User',
            },
          },
        },
      }),
    });

    const envelope = await upstream.json();
    const payload = envelope?.result ?? envelope;

    if (!upstream.ok || envelope?.ok === false) {
      res.status(upstream.status || 500).json({
        error: envelope?.description || envelope?.error || 'Telegram Serverless error',
      });
      return;
    }

    if (payload?.error) {
      const err = payload.error;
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
      res.status(status).json({
        error: errMsg,
        parameters,
      });
      return;
    }

    res.status(200).json(payload?.result ?? payload);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
}
