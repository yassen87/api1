import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import express from 'express';
import pino from 'pino';
import QRCode from 'qrcode';
import qrcodeTerminal from 'qrcode-terminal';
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  DEFAULT_CONNECTION_CONFIG,
  Browsers,
  jidNormalizedUser
} from '@whiskeysockets/baileys';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3050);
const API_KEY = String(process.env.API_KEY || '').trim();
const DEFAULT_COUNTRY_CODE = String(process.env.DEFAULT_COUNTRY_CODE || '20').replace(/\D+/g, '') || '20';
const SESSION_DIR = path.resolve(__dirname, process.env.SESSION_DIR || './session_auth');

if (!API_KEY || API_KEY === 'change_this_to_a_strong_secret_key') {
  console.warn('[WARN] API_KEY is not set or uses default placeholder in .env. Please set a strong API_KEY!');
}

const logger = pino({ level: process.env.LOG_LEVEL || 'silent' });
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '512kb' }));
app.use(express.urlencoded({ extended: false, limit: '512kb' }));

// WhatsApp connection state
let sock = null;
let connectionState = 'disconnected'; // 'connecting' | 'qr_ready' | 'connected' | 'disconnected'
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
    fs.mkdirSync(SESSION_DIR, { recursive: true });
    fs.writeFileSync(path.join(SESSION_DIR, '.v7_ready'), '1');
  } catch (err) {
    console.error('[ERROR] Failed clearing session folder:', err.message);
  }
}

async function resolveLatestWaVersion() {
  try {
    const live = await fetchLatestWaWebVersion();
    if (live && Array.isArray(live.version) && live.version.length === 3) {
      return live.version;
    }
  } catch (_) {}

  try {
    const latest = await fetchLatestBaileysVersion();
    if (latest && Array.isArray(latest.version) && latest.version.length === 3) {
      return latest.version;
    }
  } catch (_) {}

  return DEFAULT_CONNECTION_CONFIG.version;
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
    const version = await resolveLatestWaVersion();
    console.log(`[INIT] Starting Baileys v7 with WA Web version: ${version.join('.')}`);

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
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          latestQrDataUrl = await QRCode.toDataURL(qr, { margin: 2, width: 300 });
        } catch (_) {
          latestQrDataUrl = null;
        }
        touchState('qr_ready', null);
        console.log('\n[QR] امسح كود QR التالي من تطبيق واتساب (الأجهزة المرتبطة):');
        qrcodeTerminal.generate(qr, { small: true });
      }

      if (connection === 'open') {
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

  let targetJid = jidNormalizedUser(`${digits}@s.whatsapp.net`);
  try {
    const results = await sock.onWhatsApp(targetJid);
    const lookup = Array.isArray(results) ? results[0] : null;
    if (lookup && lookup.exists && lookup.jid) {
      targetJid = jidNormalizedUser(lookup.jid);
    } else if (lookup && lookup.exists === false) {
      const err = new Error(`الرقم ${digits} غير مسجل على واتساب.`);
      err.statusCode = 422;
      throw err;
    }
  } catch (lookupErr) {
    if (lookupErr.statusCode === 422) {
      throw lookupErr;
    }
    console.warn('[WARN] onWhatsApp lookup skipped, falling back to direct JID:', lookupErr.message);
  }

  const sent = await sock.sendMessage(targetJid, { text: message });
  return {
    to: digits,
    jid: targetJid,
    message_id: (sent && sent.key && sent.key.id) || null
  };
}

// Built-in RTL Arabic Web Dashboard (protected by X-Api-Key against /status)
const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>بوابة ربط واتساب | متجر الدراويش</title>
  <style>
    :root { --navy:#0D223F; --teal:#0D7A75; --bg:#F1F5F9; --border:#E2E8F0; --muted:#64748B; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:Tahoma,'Segoe UI',Arial,sans-serif; background:var(--bg); color:#0F172A; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:20px; }
    .card { background:#fff; border:1px solid var(--border); border-radius:18px; max-width:540px; width:100%; padding:26px; box-shadow:0 12px 32px rgba(13,34,63,.08); }
    .head { display:flex; justify-content:space-between; align-items:center; gap:10px; border-bottom:1px solid var(--border); padding-bottom:14px; margin-bottom:18px; }
    h1 { margin:0; font-size:19px; color:var(--navy); }
    .badge { padding:5px 12px; border-radius:999px; font-size:12px; font-weight:700; }
    .b-wait { background:#FEF3C7; color:#92400E; }
    .b-ok { background:#DCFCE7; color:#166534; }
    .b-err { background:#FEE2E2; color:#991B1B; }
    label { display:block; font-size:13px; font-weight:700; margin-bottom:6px; color:var(--navy); }
    input, textarea { width:100%; padding:11px 13px; border:1.5px solid #CBD5E1; border-radius:10px; font-size:14px; font-family:inherit; margin-bottom:12px; }
    button { cursor:pointer; border:none; border-radius:10px; padding:11px 16px; font-size:14px; font-weight:700; font-family:inherit; transition:.15s; }
    .btn-main { background:var(--navy); color:#fff; width:100%; }
    .btn-wa { background:#16A34A; color:#fff; width:100%; }
    .btn-out { background:#F8FAFC; color:var(--navy); border:1.5px solid #CBD5E1; }
    .btn-red { background:#FEE2E2; color:#991B1B; }
    .qr-box { text-align:center; background:#F8FAFC; border:1.5px solid var(--border); border-radius:14px; padding:18px; margin-bottom:14px; }
    .qr-box img { width:240px; height:240px; background:#fff; padding:10px; border-radius:12px; border:2px solid var(--teal); }
    .msg { font-size:13.5px; color:var(--muted); line-height:1.7; }
    .toast { display:none; margin-top:12px; padding:10px 12px; border-radius:10px; font-size:13px; font-weight:700; }
  </style>
</head>
<body>
  <div class="card">
    <div class="head">
      <h1>بوابة ربط واتساب — الدراويش</h1>
      <span id="badge" class="badge b-wait">تحقق من المفتاح</span>
    </div>

    <div id="auth-view">
      <p class="msg" style="margin-top:0">أدخل مفتاح الأمان (<code>API_KEY</code>) الموجود في الـ VPS لعرض كود الـ QR وإدارة الاتصال:</p>
      <label>مفتاح الأمان (API Key)</label>
      <input type="password" id="api-key-input" dir="ltr" placeholder="أدخل API_KEY هنا...">
      <button class="btn-main" onclick="saveKey()">دخول وعرض حالة الواتساب</button>
      <div id="auth-err" class="toast b-err"></div>
    </div>

    <div id="app-view" style="display:none">
      <div class="qr-box">
        <div id="state-text" class="msg">جاري فحص حالة الاتصال...</div>
        <div id="qr-wrap" style="display:none; margin-top:10px">
          <img id="qr-img" alt="WhatsApp QR">
          <p class="msg" style="color:#0F172A;font-weight:700;margin:10px 0 0">افتح واتساب ← الأجهزة المرتبطة ← ربط جهاز ← امسح الكود</p>
        </div>
        <div id="ok-wrap" style="display:none">
          <div style="font-size:34px;margin-bottom:6px">✅</div>
          <strong style="color:#166534;font-size:16px;display:block">واتساب متصل وجاهز لإرسال إشعارات الطلبات!</strong>
          <div id="ok-phone" dir="ltr" style="margin-top:6px;font-weight:700;color:var(--navy)"></div>
        </div>
      </div>

      <div id="pair-wrap" style="display:none;margin-bottom:14px;padding:12px;border:1px dashed #CBD5E1;border-radius:12px">
        <label>أو الربط بكود نصي بدون كاميرا (رقم دولي مثل 201001234567):</label>
        <div style="display:flex;gap:8px">
          <input type="text" id="pair-phone" dir="ltr" placeholder="201001234567" style="margin:0">
          <button class="btn-out" onclick="getPairCode()" style="white-space:nowrap">طلب الكود</button>
        </div>
        <div id="pair-code-box" dir="ltr" style="display:none;margin-top:8px;padding:8px;background:#FEF3C7;color:#92400E;border-radius:8px;text-align:center;font-weight:900;font-size:18px;letter-spacing:2px"></div>
      </div>

      <div style="border-top:1px solid var(--border);padding-top:14px;margin-top:10px">
        <label>إرسال رسالة تجريبية سريعة</label>
        <input type="text" id="test-phone" dir="ltr" placeholder="رقم الموبايل (مثال: 01001234567)">
        <textarea id="test-msg" rows="2">تجربة إرسال من سيرفر واتساب الدراويش بنجاح!</textarea>
        <button class="btn-wa" onclick="sendTest()">إرسال رسالة تجريبية</button>
        <div id="test-toast" class="toast"></div>
      </div>

      <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap">
        <button class="btn-out" style="flex:1" onclick="apiPost('/reconnect')">تحديث / QR جديد</button>
        <button class="btn-red" onclick="if(confirm('تسجيل الخروج من الرقم الحالي؟')) apiPost('/logout')">تسجيل خروج الرقم</button>
        <button class="btn-out" onclick="clearKey()">قفل الصفحة</button>
      </div>
    </div>
  </div>

  <script>
    var KEY = localStorage.getItem('drw_wa_key') || '';
    var pollTimer = null;

    function showToast(id, text, ok) {
      var el = document.getElementById(id);
      el.style.display = 'block';
      el.className = 'toast ' + (ok ? 'b-ok' : 'b-err');
      el.textContent = text;
    }

    function saveKey() {
      var val = (document.getElementById('api-key-input').value || '').trim();
      if (!val) return;
      KEY = val;
      checkStatus(true);
    }

    function clearKey() {
      localStorage.removeItem('drw_wa_key');
      KEY = '';
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      document.getElementById('app-view').style.display = 'none';
      document.getElementById('auth-view').style.display = 'block';
      document.getElementById('badge').className = 'badge b-wait';
      document.getElementById('badge').textContent = 'مغلق';
    }

    function checkStatus(fromLogin) {
      if (!KEY) return;
      fetch('/status', { headers: { 'X-Api-Key': KEY } })
        .then(function(r) { return r.json().then(function(d){ return { code:r.status, data:d }; }); })
        .then(function(res) {
          if (res.code === 401) {
            if (fromLogin) showToast('auth-err', 'مفتاح الأمان (API Key) غير صحيح.', false);
            clearKey();
            return;
          }
          localStorage.setItem('drw_wa_key', KEY);
          document.getElementById('auth-err').style.display = 'none';
          document.getElementById('auth-view').style.display = 'none';
          document.getElementById('app-view').style.display = 'block';
          if (!pollTimer) pollTimer = setInterval(function(){ checkStatus(false); }, 4500);

          var d = res.data || {};
          var badge = document.getElementById('badge');
          var stText = document.getElementById('state-text');
          var qrWrap = document.getElementById('qr-wrap');
          var okWrap = document.getElementById('ok-wrap');
          var pairWrap = document.getElementById('pair-wrap');

          qrWrap.style.display = 'none';
          okWrap.style.display = 'none';

          if (d.connected) {
            badge.className = 'badge b-ok';
            badge.textContent = 'متصل ونشط ✓';
            stText.style.display = 'none';
            okWrap.style.display = 'block';
            pairWrap.style.display = 'none';
            document.getElementById('ok-phone').textContent = (d.phone ? '+' + d.phone : '') + (d.name ? ' (' + d.name + ')' : '');
          } else if (d.status === 'qr_ready' && d.qr_data_url && d.qr_data_url.indexOf('data:image/') === 0) {
            badge.className = 'badge b-wait';
            badge.textContent = 'بانتظار مسح QR';
            stText.style.display = 'none';
            document.getElementById('qr-img').src = d.qr_data_url;
            qrWrap.style.display = 'block';
            pairWrap.style.display = 'block';
          } else {
            badge.className = 'badge b-wait';
            badge.textContent = 'جاري التهيئة...';
            stText.style.display = 'block';
            stText.textContent = 'جاري تجهيز جلسة واتساب وتوليد كود الـ QR... انتظر ثواني.';
            pairWrap.style.display = 'block';
          }
        })
        .catch(function() {
          if (fromLogin) showToast('auth-err', 'تعذر الاتصال بالسيرفر.', false);
        });
    }

    function apiPost(path, body) {
      fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY },
        body: JSON.stringify(body || {})
      }).then(function(){ setTimeout(function(){ checkStatus(false); }, 1200); });
    }

    function getPairCode() {
      var ph = (document.getElementById('pair-phone').value || '').trim();
      if (!ph) return;
      var box = document.getElementById('pair-code-box');
      box.style.display = 'block';
      box.textContent = 'جاري طلب الكود...';
      fetch('/pair-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY },
        body: JSON.stringify({ phone: ph })
      }).then(function(r){ return r.json(); }).then(function(d){
        box.textContent = (d && d.ok && d.pairing_code) ? ('كود الربط: ' + d.pairing_code) : (d.error || 'فشل طلب الكود');
      });
    }

    function sendTest() {
      var ph = (document.getElementById('test-phone').value || '').trim();
      var msg = (document.getElementById('test-msg').value || '').trim();
      if (!ph || !msg) return showToast('test-toast', 'أدخل الرقم والرسالة أولاً', false);
      showToast('test-toast', 'جاري الإرسال...', true);
      fetch('/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY },
        body: JSON.stringify({ phone: ph, message: msg })
      }).then(function(r){ return r.json(); }).then(function(d){
        if (d && d.ok) showToast('test-toast', 'تم إرسال الرسالة بنجاح إلى ' + d.to + ' ✓', true);
        else showToast('test-toast', 'فشل الإرسال: ' + (d.error || 'تأكد من مسح الـ QR أولاً'), false);
      });
    }

    if (KEY) {
      document.getElementById('api-key-input').value = KEY;
      checkStatus(false);
    }
  </script>
</body>
</html>`;

app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=UTF-8');
  res.send(DASHBOARD_HTML);
});

// Public health check
app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'darawish-whatsapp-api',
    version: '2.0.0',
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
    console.error('[SEND_ERROR]', err?.message, err?.data || err?.output || '');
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
  console.log(` Al-Darawish WhatsApp API v2 (Baileys 7.3) port ${PORT}`);
  console.log(`====================================================`);
  startWhatsApp();
});
