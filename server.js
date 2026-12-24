'use strict';

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const pino = require('pino');
const QRCode = require('qrcode');
const qrcodeTerminal = require('qrcode-terminal');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers
} = require('@whiskeysockets/baileys');

const PORT = Number(process.env.PORT || 3000);
const API_KEY = String(process.env.API_KEY || '').trim();
const DEFAULT_COUNTRY_CODE = String(process.env.DEFAULT_COUNTRY_CODE || '20').replace(/\D+/g, '') || '20';
const SESSION_DIR = path.resolve(__dirname, process.env.SESSION_DIR || './session_auth');

if (!API_KEY || API_KEY === 'change_this_to_a_strong_secret_key') {
  console.warn('[WARN] API_KEY is not set or uses default placeholder in .env. Please set a strong API_KEY!');
}

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' });
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '512kb' }));
app.use(express.urlencoded({ extended: false, limit: '512kb' }));

// WhatsApp connection state
let sock = null;
let connectionState = 'disconnected'; // 'connecting' | 'qr_ready' | 'connected' | 'disconnected'
let latestQrRaw = null;
let latestQrDataUrl = null;
let connectedPhone = null;
let connectedName = null;
let lastError = null;
let updatedAt = new Date().toISOString();
let reconnectTimer = null;
let isStarting = false;

function touchState(state, errMsg = null) {
  connectionState = state;
  if (errMsg !== undefined) {
    lastError = errMsg;
  }
  updatedAt = new Date().toISOString();
}

function normalizePhone(rawPhone) {
  let digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Egyptian local mobile format: 01XXXXXXXXX (11 digits) -> 201XXXXXXXXX
  if (DEFAULT_COUNTRY_CODE === '20' && digits.length === 11 && digits.startsWith('01')) {
    digits = '2' + digits;
  } else if (digits.startsWith('0') && digits.length >= 9 && digits.length <= 11) {
    digits = DEFAULT_COUNTRY_CODE + digits.slice(1);
  }

  return digits;
}

function clearSessionFolder() {
  try {
    if (fs.existsSync(SESSION_DIR)) {
      fs.rmSync(SESSION_DIR, { recursive: true, force: true });
    }
  } catch (err) {
    console.error('[ERROR] Failed clearing session folder:', err.message);
  }
}

async function startWhatsApp() {
  if (isStarting) return;
  isStarting = true;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  try {
    if (!fs.existsSync(SESSION_DIR)) {
      fs.mkdirSync(SESSION_DIR, { recursive: true });
    }

    touchState('connecting', null);

    const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);

    let version = [2, 3000, 1015901307];
    try {
      const latest = await fetchLatestBaileysVersion();
      if (latest && Array.isArray(latest.version)) {
        version = latest.version;
      }
    } catch (_) {
      // Fallback version works if GitHub/WA version check is unreachable
    }

    if (sock) {
      try {
        sock.ev.removeAllListeners();
        sock.end(undefined);
      } catch (_) {}
      sock = null;
    }

    sock = makeWASocket({
      version,
      logger,
      auth: state,
      printQRInTerminal: false,
      browser: Browsers.ubuntu('Al-Darawish Store'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        latestQrRaw = qr;
        try {
          latestQrDataUrl = await QRCode.toDataURL(qr, { margin: 2, width: 300 });
        } catch (qrErr) {
          latestQrDataUrl = null;
        }
        touchState('qr_ready', null);
        console.log('\n[QR] امسح كود QR التالي من تطبيق واتساب (الأجهزة المرتبطة):');
        qrcodeTerminal.generate(qr, { small: true });
      }

      if (connection === 'open') {
        latestQrRaw = null;
        latestQrDataUrl = null;
        const rawId = (sock.user && sock.user.id) ? String(sock.user.id) : '';
        connectedPhone = rawId.split(':')[0].split('@')[0] || null;
        connectedName = (sock.user && (sock.user.name || sock.user.verifiedName)) || null;
        touchState('connected', null);
        console.log(`[CONNECTED] تم الاتصال بواتساب بنجاح: ${connectedPhone || 'Unknown'}`);
      }

      if (connection === 'close') {
        const statusCode =
          lastDisconnect &&
          lastDisconnect.error &&
          lastDisconnect.error.output
            ? lastDisconnect.error.output.statusCode
            : null;

        const reasonMsg =
          (lastDisconnect && lastDisconnect.error && lastDisconnect.error.message) ||
          `Connection closed (${statusCode || 'unknown'})`;

        connectedPhone = null;
        connectedName = null;
        latestQrRaw = null;
        latestQrDataUrl = null;

        const loggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;

        if (loggedOut) {
          console.warn('[LOGOUT] تم تسجيل الخروج من واتساب. جاري تهيئة جلسة جديدة...');
          touchState('disconnected', 'Logged out from WhatsApp');
          clearSessionFolder();
          reconnectTimer = setTimeout(() => {
            startWhatsApp();
          }, 2000);
        } else {
          console.warn(`[DISCONNECTED] انقطع الاتصال (${reasonMsg})، جاري إعادة المحاولة...`);
          touchState('connecting', reasonMsg);
          reconnectTimer = setTimeout(() => {
            startWhatsApp();
          }, 4000);
        }
      }
    });
  } catch (err) {
    console.error('[FATAL] WhatsApp startup error:', err);
    touchState('disconnected', err.message || 'Startup failed');
    reconnectTimer = setTimeout(() => {
      startWhatsApp();
    }, 5000);
  } finally {
    isStarting = false;
  }
}

// Constant-time API key verification middleware
function requireApiKey(req, res, next) {
  if (!API_KEY) {
    return res.status(500).json({
      ok: false,
      error: 'Server API_KEY is not configured in .env'
    });
  }

  let provided = String(req.headers['x-api-key'] || '').trim();
  if (!provided && req.headers.authorization) {
    const auth = String(req.headers.authorization);
    if (auth.toLowerCase().startsWith('bearer ')) {
      provided = auth.slice(7).trim();
    }
  }

  const expectedBuf = Buffer.from(API_KEY, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');

  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    return res.status(401).json({
      ok: false,
      error: 'Unauthorized: Invalid API Key'
    });
  }

  return next();
}

async function resolveJidAndSend(rawPhone, textMessage) {
  if (!sock || connectionState !== 'connected') {
    const err = new Error('WhatsApp is not connected yet. Please scan the QR code first.');
    err.statusCode = 503;
    throw err;
  }

  const digits = normalizePhone(rawPhone);
  if (!digits || digits.length < 8 || digits.length > 16) {
    const err = new Error('Invalid recipient phone number.');
    err.statusCode = 400;
    throw err;
  }

  const message = String(textMessage || '').trim();
  if (!message) {
    const err = new Error('Message text cannot be empty.');
    err.statusCode = 400;
    throw err;
  }
  if (message.length > 4096) {
    const err = new Error('Message exceeds maximum length (4096 characters).');
    err.statusCode = 400;
    throw err;
  }

  let targetJid = `${digits}@s.whatsapp.net`;
  try {
    const [lookup] = await sock.onWhatsApp(digits);
    if (lookup && lookup.exists && lookup.jid) {
      targetJid = lookup.jid;
    } else if (lookup && lookup.exists === false) {
      const err = new Error(`Phone number ${digits} is not registered on WhatsApp.`);
      err.statusCode = 422;
      throw err;
    }
  } catch (lookupErr) {
    if (lookupErr.statusCode === 422) {
      throw lookupErr;
    }
    // If lookup check times out transiently, fall back to standard JID send
  }

  const sent = await sock.sendMessage(targetJid, { text: message });
  return {
    to: digits,
    jid: targetJid,
    message_id: (sent && sent.key && sent.key.id) || null
  };
}

// Public health check
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'darawish-whatsapp-api',
    status: connectionState,
    connected: connectionState === 'connected',
    updated_at: updatedAt
  });
});

// Authenticated connection status & QR code
app.get('/status', requireApiKey, (req, res) => {
  res.json({
    ok: true,
    status: connectionState,
    connected: connectionState === 'connected',
    phone: connectedPhone,
    name: connectedName,
    qr_data_url: connectionState === 'qr_ready' ? latestQrDataUrl : null,
    last_error: lastError,
    updated_at: updatedAt
  });
});

// Request 8-digit pairing code (alternative to QR code)
app.post('/pair-code', requireApiKey, async (req, res) => {
  try {
    if (connectionState === 'connected') {
      return res.status(400).json({
        ok: false,
        error: 'WhatsApp is already connected.'
      });
    }
    if (!sock) {
      await startWhatsApp();
    }
    const digits = normalizePhone(req.body.phone);
    if (!digits || digits.length < 10 || digits.length > 15) {
      return res.status(400).json({
        ok: false,
        error: 'برجاء إدخال رقم واتساب دولي صحيح (مثال: 201001234567).'
      });
    }
    const code = await sock.requestPairingCode(digits);
    return res.json({
      ok: true,
      phone: digits,
      pairing_code: code
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'Failed to generate pairing code'
    });
  }
});

// Send single WhatsApp message
app.post('/send', requireApiKey, async (req, res) => {
  try {
    const result = await resolveJidAndSend(req.body.phone, req.body.message);
    return res.json({
      ok: true,
      ...result
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({
      ok: false,
      error: err.message || 'Failed to send WhatsApp message'
    });
  }
});

// Force reconnect / refresh QR
app.post('/reconnect', requireApiKey, async (req, res) => {
  try {
    await startWhatsApp();
    return res.json({
      ok: true,
      status: connectionState
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'Reconnect failed'
    });
  }
});

// Logout & reset WhatsApp session
app.post('/logout', requireApiKey, async (req, res) => {
  try {
    if (sock) {
      try {
        await sock.logout();
      } catch (_) {}
      try {
        sock.ev.removeAllListeners();
        sock.end(undefined);
      } catch (_) {}
      sock = null;
    }
    connectedPhone = null;
    connectedName = null;
    latestQrRaw = null;
    latestQrDataUrl = null;
    clearSessionFolder();
    touchState('disconnected', null);

    setTimeout(() => {
      startWhatsApp();
    }, 1000);

    return res.json({
      ok: true,
      message: 'Logged out and generating new QR session.'
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err.message || 'Logout failed'
    });
  }
});

app.use((req, res) => {
  res.status(404).json({ ok: false, error: 'Endpoint not found' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`====================================================`);
  console.log(` Al-Darawish WhatsApp API running on port ${PORT}`);
  console.log(`====================================================`);
  startWhatsApp();
});
