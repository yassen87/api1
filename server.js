import 'dotenv/config';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import express from 'express';
import { MultiSessionManager, isValidSessionId } from './sessionManager.js';
import { DASHBOARD_HTML } from './dashboardHtml.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3050);
const MASTER_API_KEY = String(process.env.API_KEY || '').trim();
const DEFAULT_COUNTRY_CODE = String(process.env.DEFAULT_COUNTRY_CODE || '20').replace(/\D+/g, '') || '20';
const DEFAULT_SESSION_DIR = path.resolve(__dirname, process.env.SESSION_DIR || './session_auth');

if (!MASTER_API_KEY || MASTER_API_KEY === 'change_this_to_a_strong_secret_key') {
  console.warn('[WARN] Master API_KEY is not set or uses default placeholder in .env!');
}

const manager = new MultiSessionManager({
  baseDir: __dirname,
  defaultSessionDir: DEFAULT_SESSION_DIR,
  defaultCountryCode: DEFAULT_COUNTRY_CODE,
  logLevel: process.env.LOG_LEVEL || 'silent'
});

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: false, limit: '12mb' }));

function extractProvidedKey(req) {
  let provided = String(req.headers['x-api-key'] || '').trim();
  if (!provided && req.headers.authorization) {
    const auth = String(req.headers.authorization);
    if (auth.toLowerCase().startsWith('bearer ')) {
      provided = auth.slice(7).trim();
    }
  }
  return provided;
}

function isMasterKey(provided) {
  if (!MASTER_API_KEY || !provided) return false;
  const expectedBuf = Buffer.from(MASTER_API_KEY, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  return expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);
}

function requireMasterKey(req, res, next) {
  if (!MASTER_API_KEY) {
    return res.status(500).json({ ok: false, error: 'Master API_KEY is not configured in .env' });
  }
  const provided = extractProvidedKey(req);
  if (!isMasterKey(provided)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized: Master API Key required' });
  }
  req.isMaster = true;
  return next();
}

/**
 * Authenticates either Master API_KEY (can access any session)
 * OR a Project-specific API key (scoped strictly to its own session).
 */
function requireSessionAuth(req, res, next) {
  if (!MASTER_API_KEY) {
    return res.status(500).json({ ok: false, error: 'Server API_KEY is not configured in .env' });
  }

  const provided = extractProvidedKey(req);
  const master = isMasterKey(provided);
  const projectSessionId = !master ? manager.findSessionByProjectKey(provided) : null;

  if (!master && !projectSessionId) {
    return res.status(401).json({ ok: false, error: 'Unauthorized: Invalid API Key' });
  }

  const requestedSession =
    req.params.sessionId ||
    req.query.session ||
    (req.body && req.body.session) ||
    projectSessionId ||
    'default';

  const sessionId = String(requestedSession).trim().toLowerCase();
  if (!isValidSessionId(sessionId)) {
    return res.status(400).json({ ok: false, error: 'Invalid session ID format' });
  }

  if (!master && projectSessionId !== sessionId) {
    return res.status(403).json({
      ok: false,
      error: `Forbidden: This project API key is only authorized for session '${projectSessionId}'.`
    });
  }

  if (!manager.configs[sessionId]) {
    return res.status(404).json({
      ok: false,
      error: `Session '${sessionId}' does not exist. Create it from the dashboard first.`
    });
  }

  req.isMaster = master;
  req.targetSessionId = sessionId;
  return next();
}

// Built-in Multi-Project Dashboard UI
app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=UTF-8');
  res.send(DASHBOARD_HTML);
});

// Public health check
app.get('/health', (req, res) => {
  const def = manager.getSessionStatus('default');
  const all = manager.listSessionsSummary();
  res.json({
    ok: true,
    service: 'baileys-multisession-whatsapp-gateway',
    version: '3.0.0',
    status: def ? def.status : 'disconnected',
    connected: Boolean(def && def.connected),
    total_sessions: all.length,
    connected_sessions: all.filter((s) => s.connected).length
  });
});

// =========================================================
// Master Multi-Project Management Endpoints
// =========================================================
app.get('/sessions', requireMasterKey, (req, res) => {
  res.json({
    ok: true,
    sessions: manager.listSessionsSummary()
  });
});

app.post('/sessions', requireMasterKey, async (req, res) => {
  try {
    const created = await manager.createSession({
      id: req.body.id,
      title: req.body.title
    });
    return res.status(201).json({ ok: true, session: created });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

app.delete('/sessions/:sessionId', requireMasterKey, async (req, res) => {
  try {
    await manager.deleteSession(String(req.params.sessionId).trim().toLowerCase());
    return res.json({ ok: true });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

app.get('/sessions/:sessionId/config', requireMasterKey, (req, res) => {
  const id = String(req.params.sessionId).trim().toLowerCase();
  const cfg = manager.getSessionConfig(id, true);
  if (!cfg) {
    return res.status(404).json({ ok: false, error: 'Session not found' });
  }
  return res.json({ ok: true, config: cfg });
});

app.post('/sessions/:sessionId/config', requireMasterKey, (req, res) => {
  try {
    const id = String(req.params.sessionId).trim().toLowerCase();
    const updated = manager.updateSessionConfig(id, req.body || {});
    return res.json({ ok: true, config: updated });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

app.post('/sessions/:sessionId/test-webhook', requireMasterKey, async (req, res) => {
  try {
    const id = String(req.params.sessionId).trim().toLowerCase();
    const result = await manager.testWebhook(id);
    return res.status(result.ok ? 200 : 502).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message });
  }
});

// =========================================================
// Per-Session & Backward-Compatible Messaging Endpoints
// (Supports both Master API Key and per-project API keys,
//  and whatsapp-web.js payload conventions: phone/number/to/chatId & message/text/body)
// =========================================================
function handleGetStatus(req, res) {
  const st = manager.getSessionStatus(req.targetSessionId);
  if (!st) {
    return res.status(404).json({ ok: false, error: 'Session not found' });
  }
  return res.json(st);
}

async function handleSendText(req, res) {
  try {
    const b = req.body || {};
    const recipient = b.phone || b.number || b.to || b.chatId;
    const text = b.message ?? b.text ?? b.body;
    const result = await manager.sendTextMessage(req.targetSessionId, recipient, text);
    return res.json({ ok: true, ...result });
  } catch (err) {
    console.error(`[SEND_ERROR:${req.targetSessionId}]`, err?.message);
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to send WhatsApp message'
    });
  }
}

async function handleSendMedia(req, res) {
  try {
    const b = req.body || {};
    const recipient = b.phone || b.number || b.to || b.chatId;
    const result = await manager.sendMediaMessage(req.targetSessionId, {
      recipient,
      type: b.type || 'image',
      url: b.url || b.mediaUrl,
      base64: b.base64,
      caption: b.caption ?? b.message ?? '',
      fileName: b.fileName || b.filename,
      mimetype: b.mimetype
    });
    return res.json({ ok: true, ...result });
  } catch (err) {
    console.error(`[SEND_MEDIA_ERROR:${req.targetSessionId}]`, err?.message);
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to send media message'
    });
  }
}

async function handlePairCode(req, res) {
  try {
    const b = req.body || {};
    const result = await manager.requestPairingCode(req.targetSessionId, b.phone || b.number);
    return res.json({ ok: true, ...result });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to generate pairing code'
    });
  }
}

async function handleReconnect(req, res) {
  try {
    await manager.startSession(req.targetSessionId);
    const st = manager.getSessionStatus(req.targetSessionId);
    return res.json({ ok: true, session: req.targetSessionId, status: st?.status || 'connecting' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Reconnect failed' });
  }
}

async function handleLogout(req, res) {
  try {
    const result = await manager.logoutSession(req.targetSessionId);
    return res.json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message || 'Logout failed' });
  }
}

function handleGetMessages(req, res) {
  return res.json({
    ok: true,
    session: req.targetSessionId,
    messages: manager.getRecentMessages(req.targetSessionId)
  });
}

// Explicit Multi-Session paths
app.get('/sessions/:sessionId/status', requireSessionAuth, handleGetStatus);
app.post('/sessions/:sessionId/send', requireSessionAuth, handleSendText);
app.post('/sessions/:sessionId/send-message', requireSessionAuth, handleSendText);
app.post('/sessions/:sessionId/send-media', requireSessionAuth, handleSendMedia);
app.post('/sessions/:sessionId/pair-code', requireSessionAuth, handlePairCode);
app.post('/sessions/:sessionId/reconnect', requireSessionAuth, handleReconnect);
app.post('/sessions/:sessionId/logout', requireSessionAuth, handleLogout);
app.get('/sessions/:sessionId/messages', requireSessionAuth, handleGetMessages);

// Default / Backward-compatible & whatsapp-web.js drop-in paths
// (Automatically routes to 'default' for Master Key, or to the matched Project's session when a Project API Key is passed!)
app.get('/status', requireSessionAuth, handleGetStatus);
app.post('/send', requireSessionAuth, handleSendText);
app.post('/send-message', requireSessionAuth, handleSendText);
app.post('/api/sendText', requireSessionAuth, handleSendText);
app.post('/send-media', requireSessionAuth, handleSendMedia);
app.post('/pair-code', requireSessionAuth, handlePairCode);
app.post('/reconnect', requireSessionAuth, handleReconnect);
app.post('/logout', requireSessionAuth, handleLogout);
app.get('/messages', requireSessionAuth, handleGetMessages);

app.use((req, res) => {
  res.status(404).json({ ok: false, error: 'Endpoint not found' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`========================================================`);
  console.log(` Baileys v7 Multi-Project WhatsApp Gateway on port ${PORT}`);
  console.log(`========================================================`);
  manager.initAllSavedSessions();
});
