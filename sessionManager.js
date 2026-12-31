import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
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
  jidNormalizedUser,
  isJidGroup,
  isLidUser
} from '@whiskeysockets/baileys';

const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{2,36}$/;

export function isValidSessionId(id) {
  return typeof id === 'string' && SESSION_ID_REGEX.test(id);
}

export function generateProjectApiKey() {
  return 'wa_' + crypto.randomBytes(20).toString('hex');
}

export class MultiSessionManager {
  constructor({ baseDir, defaultSessionDir, defaultCountryCode = '20', logLevel = 'silent' }) {
    this.baseDir = baseDir;
    this.defaultSessionDir = defaultSessionDir;
    this.sessionsRootDir = path.resolve(baseDir, './sessions');
    this.configFilePath = path.resolve(baseDir, './sessions_config.json');
    this.defaultCountryCode = String(defaultCountryCode || '20').replace(/\D+/g, '') || '20';
    this.logger = pino({ level: logLevel });

    /** @type {Map<string, object>} */
    this.sessions = new Map();
    /** @type {Object<string, object>} */
    this.configs = {};
    this.cachedWaVersion = null;
    this.cachedWaVersionAt = 0;

    if (!fs.existsSync(this.sessionsRootDir)) {
      fs.mkdirSync(this.sessionsRootDir, { recursive: true });
    }

    this.loadConfigs();
  }

  loadConfigs() {
    try {
      if (fs.existsSync(this.configFilePath)) {
        const raw = JSON.parse(fs.readFileSync(this.configFilePath, 'utf8'));
        if (raw && typeof raw === 'object') {
          this.configs = raw;
        }
      }
    } catch (err) {
      console.error('[CONFIG] Failed reading sessions_config.json:', err.message);
      this.configs = {};
    }

    // Ensure built-in sessions always exist: 'default' (Al-Darawish) and 'hr' (HR Manager Bot)
    let changed = false;
    if (!this.configs.default) {
      this.configs.default = this.buildDefaultConfig('default', 'متجر الدراويش (الرئيسي)', false);
      changed = true;
    } else {
      this.configs.default = {
        ...this.buildDefaultConfig('default', 'متجر الدراويش (الرئيسي)', false),
        ...this.configs.default,
        id: 'default'
      };
    }

    if (!this.configs.hr) {
      this.configs.hr = this.buildDefaultConfig('hr', 'نظام الـ HR (بوت المدير)', true);
      changed = true;
    } else {
      this.configs.hr = {
        ...this.buildDefaultConfig('hr', 'نظام الـ HR (بوت المدير)', false),
        ...this.configs.hr,
        id: 'hr'
      };
    }

    if (changed) {
      this.saveConfigs();
    }
  }

  buildDefaultConfig(id, title, generateKey = true) {
    return {
      id,
      title: String(title || id).trim().slice(0, 80) || id,
      project_api_key: generateKey ? generateProjectApiKey() : '',
      webhook_enabled: false,
      webhook_url: '',
      webhook_secret: '',
      ignore_groups: true,
      auto_reply_enabled: false,
      auto_replies: [],
      created_at: new Date().toISOString()
    };
  }

  saveConfigs() {
    try {
      fs.writeFileSync(this.configFilePath, JSON.stringify(this.configs, null, 2), 'utf8');
    } catch (err) {
      console.error('[CONFIG] Failed saving sessions_config.json:', err.message);
    }
  }

  getAuthDir(sessionId) {
    if (sessionId === 'default') {
      return this.defaultSessionDir;
    }
    return path.join(this.sessionsRootDir, sessionId);
  }

  async resolveWaVersion() {
    const now = Date.now();
    if (this.cachedWaVersion && now - this.cachedWaVersionAt < 6 * 3600 * 1000) {
      return this.cachedWaVersion;
    }
    try {
      const live = await fetchLatestWaWebVersion();
      if (live && Array.isArray(live.version) && live.version.length === 3) {
        this.cachedWaVersion = live.version;
        this.cachedWaVersionAt = now;
        return live.version;
      }
    } catch (_) {}

    try {
      const latest = await fetchLatestBaileysVersion();
      if (latest && Array.isArray(latest.version) && latest.version.length === 3) {
        this.cachedWaVersion = latest.version;
        this.cachedWaVersionAt = now;
        return latest.version;
      }
    } catch (_) {}

    return DEFAULT_CONNECTION_CONFIG.version;
  }

  async initAllSavedSessions() {
    const ids = Object.keys(this.configs);
    for (const id of ids) {
      if (!isValidSessionId(id)) continue;
      await this.startSession(id);
    }
  }

  ensureSessionRuntime(sessionId) {
    let runtime = this.sessions.get(sessionId);
    if (!runtime) {
      runtime = {
        id: sessionId,
        sock: null,
        status: 'disconnected', // 'connecting' | 'qr_ready' | 'connected' | 'disconnected'
        qrDataUrl: null,
        phone: null,
        name: null,
        lastError: null,
        updatedAt: new Date().toISOString(),
        reconnectTimer: null,
        isStarting: false,
        recentMessages: [],
        welcomeCooldowns: new Map(),
        botSentIds: new Set()
      };
      this.sessions.set(sessionId, runtime);
    }
    return runtime;
  }

  touchRuntime(runtime, status, errMsg = null) {
    runtime.status = status;
    if (errMsg !== undefined) {
      runtime.lastError = errMsg;
    }
    runtime.updatedAt = new Date().toISOString();
  }

  pushMessageLog(runtime, entry) {
    runtime.recentMessages.unshift({
      id: entry.id || crypto.randomBytes(6).toString('hex'),
      direction: entry.direction, // 'in' | 'out'
      phone: entry.phone || '',
      pushName: entry.pushName || '',
      text: String(entry.text || '').slice(0, 500),
      type: entry.type || 'text',
      webhookStatus: entry.webhookStatus || null,
      autoReplied: Boolean(entry.autoReplied),
      time: new Date().toISOString()
    });
    if (runtime.recentMessages.length > 40) {
      runtime.recentMessages.length = 40;
    }
  }

  clearAuthDir(sessionId) {
    const dir = this.getAuthDir(sessionId);
    try {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, '.v7_ready'), '1');
    } catch (err) {
      console.error(`[SESSION:${sessionId}] Failed clearing auth folder:`, err.message);
    }
  }

  normalizePhone(rawInput) {
    let str = String(rawInput || '').trim();
    if (!str) return '';

    // Strip whatsapp-web.js / Baileys suffixes if passed
    str = str.replace(/@(c\.us|s\.whatsapp\.net)$/i, '');

    let digits = str.replace(/\D+/g, '');
    if (!digits) return '';

    if (digits.startsWith('00')) {
      digits = digits.slice(2);
    }

    if (this.defaultCountryCode === '20' && digits.length === 11 && digits.startsWith('01')) {
      digits = '2' + digits;
    } else if (digits.startsWith('0') && digits.length >= 9 && digits.length <= 11) {
      digits = this.defaultCountryCode + digits.slice(1);
    }

    return digits;
  }

  findSessionByProjectKey(providedKey) {
    if (!providedKey) return null;
    const providedBuf = Buffer.from(String(providedKey), 'utf8');
    for (const [id, cfg] of Object.entries(this.configs)) {
      const key = String(cfg.project_api_key || '').trim();
      if (!key) continue;
      const keyBuf = Buffer.from(key, 'utf8');
      if (keyBuf.length === providedBuf.length && crypto.timingSafeEqual(keyBuf, providedBuf)) {
        return id;
      }
    }
    return null;
  }

  listSessionsSummary() {
    return Object.keys(this.configs).map((id) => this.getSessionStatus(id));
  }

  getSessionStatus(sessionId) {
    const cfg = this.configs[sessionId];
    if (!cfg) return null;
    const rt = this.ensureSessionRuntime(sessionId);
    return {
      ok: true,
      id: sessionId,
      title: cfg.title,
      status: rt.status,
      connected: rt.status === 'connected',
      phone: rt.phone,
      name: rt.name,
      qr_data_url: rt.status === 'qr_ready' ? rt.qrDataUrl : null,
      last_error: rt.lastError,
      updated_at: rt.updatedAt,
      webhook_enabled: Boolean(cfg.webhook_enabled),
      webhook_url: cfg.webhook_url || '',
      auto_reply_enabled: Boolean(cfg.auto_reply_enabled),
      auto_replies_count: Array.isArray(cfg.auto_replies) ? cfg.auto_replies.length : 0,
      has_project_key: Boolean(cfg.project_api_key)
    };
  }

  getSessionConfig(sessionId, includeSecrets = true) {
    const cfg = this.configs[sessionId];
    if (!cfg) return null;
    return {
      id: cfg.id,
      title: cfg.title,
      project_api_key: includeSecrets ? (cfg.project_api_key || '') : undefined,
      webhook_enabled: Boolean(cfg.webhook_enabled),
      webhook_url: cfg.webhook_url || '',
      webhook_secret: includeSecrets ? (cfg.webhook_secret || '') : undefined,
      ignore_groups: cfg.ignore_groups !== false,
      auto_reply_enabled: Boolean(cfg.auto_reply_enabled),
      auto_replies: Array.isArray(cfg.auto_replies) ? cfg.auto_replies : []
    };
  }

  async createSession({ id, title }) {
    const cleanId = String(id || '').trim().toLowerCase();
    if (!isValidSessionId(cleanId)) {
      const err = new Error('معرّف المشروع (Session ID) يجب أن يتكون من حروف إنجليزية أو أرقام أو - أو _ فقط (2 إلى 36 حرفاً).');
      err.statusCode = 400;
      throw err;
    }
    if (this.configs[cleanId]) {
      const err = new Error('يوجد مشروع مسجل بهذا المعرّف بالفعل.');
      err.statusCode = 409;
      throw err;
    }

    this.configs[cleanId] = this.buildDefaultConfig(cleanId, title || cleanId, true);
    this.saveConfigs();
    await this.startSession(cleanId);
    return {
      ...this.getSessionStatus(cleanId),
      project_api_key: this.configs[cleanId].project_api_key
    };
  }

  updateSessionConfig(sessionId, payload = {}) {
    const cfg = this.configs[sessionId];
    if (!cfg) {
      const err = new Error('المشروع غير موجود.');
      err.statusCode = 404;
      throw err;
    }

    if (payload.title !== undefined) {
      const t = String(payload.title || '').trim().slice(0, 80);
      if (t) cfg.title = t;
    }

    if (payload.regenerate_key) {
      cfg.project_api_key = generateProjectApiKey();
    }

    if (payload.webhook_url !== undefined) {
      const u = String(payload.webhook_url || '').trim();
      if (u !== '') {
        let parsed;
        try {
          parsed = new URL(u);
        } catch (_) {
          const err = new Error('رابط الـ Webhook غير صالح (يجب أن يبدأ بـ http:// أو https://).');
          err.statusCode = 400;
          throw err;
        }
        if (!['http:', 'https:'].includes(parsed.protocol)) {
          const err = new Error('رابط الـ Webhook يجب أن يكون http أو https.');
          err.statusCode = 400;
          throw err;
        }
      }
      cfg.webhook_url = u;
    }

    if (payload.webhook_enabled !== undefined) {
      cfg.webhook_enabled = Boolean(payload.webhook_enabled);
    }
    if (payload.webhook_secret !== undefined) {
      cfg.webhook_secret = String(payload.webhook_secret || '').trim().slice(0, 120);
    }
    if (payload.ignore_groups !== undefined) {
      cfg.ignore_groups = Boolean(payload.ignore_groups);
    }
    if (payload.auto_reply_enabled !== undefined) {
      cfg.auto_reply_enabled = Boolean(payload.auto_reply_enabled);
    }

    if (Array.isArray(payload.auto_replies)) {
      const allowedTypes = ['contains', 'exact', 'starts_with', 'welcome'];
      cfg.auto_replies = payload.auto_replies
        .slice(0, 50)
        .map((r, idx) => ({
          id: String(r.id || `rule_${Date.now()}_${idx}`),
          match_type: allowedTypes.includes(r.match_type) ? r.match_type : 'contains',
          keyword: String(r.keyword || '').trim().slice(0, 200),
          reply: String(r.reply || '').trim().slice(0, 2000),
          enabled: r.enabled !== false
        }))
        .filter((r) => r.reply !== '' && (r.match_type === 'welcome' || r.keyword !== ''));
    }

    this.saveConfigs();
    return this.getSessionConfig(sessionId, true);
  }

  async deleteSession(sessionId) {
    if (sessionId === 'default' || sessionId === 'hr') {
      const err = new Error('لا يمكن حذف الجلسات الأساسية المدمجة (default أو hr).');
      err.statusCode = 400;
      throw err;
    }
    if (!this.configs[sessionId]) {
      const err = new Error('المشروع غير موجود.');
      err.statusCode = 404;
      throw err;
    }

    await this.stopAndCleanupSocket(sessionId, true);
    const dir = this.getAuthDir(sessionId);
    try {
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch (_) {}

    this.sessions.delete(sessionId);
    delete this.configs[sessionId];
    this.saveConfigs();
    return { ok: true };
  }

  async stopAndCleanupSocket(sessionId, doLogout = false) {
    const rt = this.sessions.get(sessionId);
    if (!rt) return;
    if (rt.reconnectTimer) {
      clearTimeout(rt.reconnectTimer);
      rt.reconnectTimer = null;
    }
    if (rt.sock) {
      if (doLogout) {
        try {
          await rt.sock.logout();
        } catch (_) {}
      }
      try {
        rt.sock.ev.removeAllListeners();
        rt.sock.end(undefined);
      } catch (_) {}
      rt.sock = null;
    }
    rt.phone = null;
    rt.name = null;
    rt.qrDataUrl = null;
  }

  async startSession(sessionId) {
    if (!this.configs[sessionId]) {
      const err = new Error(`Session '${sessionId}' is not configured.`);
      err.statusCode = 404;
      throw err;
    }

    const rt = this.ensureSessionRuntime(sessionId);
    if (rt.isStarting) return;
    rt.isStarting = true;

    if (rt.reconnectTimer) {
      clearTimeout(rt.reconnectTimer);
      rt.reconnectTimer = null;
    }

    try {
      const authDir = this.getAuthDir(sessionId);
      if (!fs.existsSync(authDir)) {
        fs.mkdirSync(authDir, { recursive: true });
      }

      this.touchRuntime(rt, 'connecting', null);

      const { state, saveCreds } = await useMultiFileAuthState(authDir);
      const version = await this.resolveWaVersion();

      await this.stopAndCleanupSocket(sessionId, false);

      const sock = makeWASocket({
        version,
        logger: this.logger,
        auth: state,
        browser: Browsers.ubuntu('Chrome'),
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false
      });

      rt.sock = sock;
      sock.ev.on('creds.update', saveCreds);

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          try {
            rt.qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, width: 300 });
          } catch (_) {
            rt.qrDataUrl = null;
          }
          this.touchRuntime(rt, 'qr_ready', null);
          console.log(`\n[QR:${sessionId}] امسح كود الـ QR لمشروع (${this.configs[sessionId]?.title || sessionId}):`);
          qrcodeTerminal.generate(qr, { small: true });
        }

        if (connection === 'open') {
          rt.qrDataUrl = null;
          const rawId = (sock.user && sock.user.id) ? String(sock.user.id) : '';
          rt.phone = rawId.split(':')[0].split('@')[0] || null;
          rt.name = (sock.user && (sock.user.name || sock.user.verifiedName)) || null;
          this.touchRuntime(rt, 'connected', null);
          console.log(`[CONNECTED:${sessionId}] متصل بنجاح: ${rt.phone || 'Unknown'}`);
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

          rt.phone = null;
          rt.name = null;
          rt.qrDataUrl = null;

          // Only reconnect if this session still exists in configs
          if (!this.configs[sessionId]) return;

          const loggedOut = statusCode === DisconnectReason.loggedOut || statusCode === 401;
          if (loggedOut) {
            console.warn(`[LOGOUT:${sessionId}] تم تسجيل الخروج، جاري تهيئة جلسة QR جديدة...`);
            this.touchRuntime(rt, 'disconnected', 'Logged out from WhatsApp');
            this.clearAuthDir(sessionId);
            rt.reconnectTimer = setTimeout(() => {
              this.startSession(sessionId);
            }, 2000);
          } else {
            console.warn(`[DISCONNECTED:${sessionId}] انقطع الاتصال (${reasonMsg})، جاري إعادة المحاولة...`);
            this.touchRuntime(rt, 'connecting', reasonMsg);
            rt.reconnectTimer = setTimeout(() => {
              this.startSession(sessionId);
            }, 4000);
          }
        }
      });

      // Incoming messages listener (Auto-Reply Bot + Webhook)
      sock.ev.on('messages.upsert', async (upsert) => {
        if (!upsert || upsert.type !== 'notify' || !Array.isArray(upsert.messages)) return;
        for (const msg of upsert.messages) {
          this.handleIncomingMessage(sessionId, msg).catch((err) => {
            console.error(`[INCOMING_ERR:${sessionId}]`, err.message);
          });
        }
      });
    } catch (err) {
      console.error(`[FATAL:${sessionId}] Startup error:`, err.message);
      this.touchRuntime(rt, 'disconnected', err.message || 'Startup failed');
      if (this.configs[sessionId]) {
        rt.reconnectTimer = setTimeout(() => {
          this.startSession(sessionId);
        }, 5000);
      }
    } finally {
      rt.isStarting = false;
    }
  }

  extractMessageTextAndType(msg) {
    const m = msg?.message;
    if (!m) return { text: '', type: 'unknown' };

    const inner =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.documentWithCaptionMessage?.message ||
      m;

    if (typeof inner.conversation === 'string') {
      return { text: inner.conversation, type: 'text' };
    }
    if (inner.extendedTextMessage?.text) {
      return { text: inner.extendedTextMessage.text, type: 'text' };
    }
    if (inner.imageMessage) {
      return { text: inner.imageMessage.caption || '', type: 'image' };
    }
    if (inner.videoMessage) {
      return { text: inner.videoMessage.caption || '', type: 'video' };
    }
    if (inner.documentMessage) {
      return { text: inner.documentMessage.caption || inner.documentMessage.fileName || '', type: 'document' };
    }
    if (inner.audioMessage) {
      return { text: '', type: inner.audioMessage.ptt ? 'voice' : 'audio' };
    }
    if (inner.locationMessage) {
      const lat = inner.locationMessage.degreesLatitude;
      const lng = inner.locationMessage.degreesLongitude;
      return { text: `${lat},${lng}`, type: 'location' };
    }
    if (inner.buttonsResponseMessage?.selectedDisplayText) {
      return { text: inner.buttonsResponseMessage.selectedDisplayText, type: 'interactive' };
    }
    if (inner.listResponseMessage?.title) {
      return { text: inner.listResponseMessage.title, type: 'interactive' };
    }
    if (inner.templateButtonReplyMessage?.selectedDisplayText) {
      return { text: inner.templateButtonReplyMessage.selectedDisplayText, type: 'interactive' };
    }
    if (inner.interactiveResponseMessage?.body?.text) {
      return { text: inner.interactiveResponseMessage.body.text, type: 'interactive' };
    }
    return { text: '', type: 'other' };
  }

  async resolveSenderPhone(sock, key) {
    const candidates = [key.remoteJid, key.remoteJidAlt, key.participant, key.participantAlt].filter(Boolean);
    for (const c of candidates) {
      if (!isLidUser(c) && !isJidGroup(c) && c.endsWith('@s.whatsapp.net')) {
        return c.split(':')[0].split('@')[0];
      }
    }
    // Try Baileys v7 signalRepository LID -> PN lookup
    const lidCandidate = candidates.find((c) => isLidUser(c));
    if (lidCandidate && sock?.signalRepository?.lidMapping?.getPNForLID) {
      try {
        const pnJid = await sock.signalRepository.lidMapping.getPNForLID(lidCandidate);
        if (pnJid) {
          return String(pnJid).split(':')[0].split('@')[0];
        }
      } catch (_) {}
    }
    return String(key.remoteJid || '').split(':')[0].split('@')[0];
  }

  matchAutoReply(cfg, runtime, senderKey, incomingText) {
    if (!cfg.auto_reply_enabled || !Array.isArray(cfg.auto_replies) || cfg.auto_replies.length === 0) {
      return null;
    }

    const clean = String(incomingText || '').trim();
    const cleanLower = clean.toLowerCase();

    for (const rule of cfg.auto_replies) {
      if (!rule || rule.enabled === false || rule.match_type === 'welcome') continue;
      const kw = String(rule.keyword || '').trim();
      const kwLower = kw.toLowerCase();
      if (!kw || !clean) continue;

      if (rule.match_type === 'exact' && cleanLower === kwLower) {
        return rule.reply;
      }
      if (rule.match_type === 'starts_with' && cleanLower.startsWith(kwLower)) {
        return rule.reply;
      }
      if (rule.match_type === 'contains' && cleanLower.includes(kwLower)) {
        return rule.reply;
      }
    }

    // Fallback welcome message (once every 12 hours per sender)
    const welcomeRule = cfg.auto_replies.find((r) => r && r.enabled !== false && r.match_type === 'welcome' && r.reply);
    if (welcomeRule && senderKey) {
      const now = Date.now();
      const lastSent = runtime.welcomeCooldowns.get(senderKey) || 0;
      if (now - lastSent > 12 * 3600 * 1000) {
        runtime.welcomeCooldowns.set(senderKey, now);
        if (runtime.welcomeCooldowns.size > 1000) {
          const firstKey = runtime.welcomeCooldowns.keys().next().value;
          runtime.welcomeCooldowns.delete(firstKey);
        }
        return welcomeRule.reply;
      }
    }

    return null;
  }

  trackBotSentId(runtime, messageId) {
    if (!messageId) return;
    runtime.botSentIds.add(messageId);
    if (runtime.botSentIds.size > 200) {
      const oldest = runtime.botSentIds.values().next().value;
      runtime.botSentIds.delete(oldest);
    }
  }

  isSelfChatJid(sock, remoteJid) {
    if (!sock?.user || !remoteJid) return false;
    const targetUser = String(remoteJid).split(':')[0].split('@')[0];
    if (!targetUser) return false;
    const myPnUser = sock.user.id ? String(sock.user.id).split(':')[0].split('@')[0] : '';
    const myLidUser = sock.user.lid ? String(sock.user.lid).split(':')[0].split('@')[0] : '';
    return (myPnUser && targetUser === myPnUser) || (myLidUser && targetUser === myLidUser);
  }

  async handleIncomingMessage(sessionId, msg) {
    const cfg = this.configs[sessionId];
    const rt = this.sessions.get(sessionId);
    if (!cfg || !rt || !rt.sock || !msg?.key) return;

    const msgId = String(msg.key.id || '');
    if (msgId && rt.botSentIds.has(msgId)) return;

    const remoteJid = String(msg.key.remoteJid || '');
    if (!remoteJid || remoteJid === 'status@broadcast') return;

    const isSelfChat = this.isSelfChatJid(rt.sock, remoteJid);
    // Ignore outbound messages sent by the user to OTHER people; only allow self-chat ("Message Yourself")
    if (msg.key.fromMe && !isSelfChat) return;

    const groupMsg = Boolean(isJidGroup(remoteJid));
    if (groupMsg && cfg.ignore_groups !== false) return;

    const { text, type } = this.extractMessageTextAndType(msg);
    if (!text && type === 'unknown') return;

    const senderPhone = isSelfChat && rt.phone
      ? rt.phone
      : await this.resolveSenderPhone(rt.sock, msg.key);
    const pushName = String(msg.pushName || '').trim();
    const timestamp = Number(msg.messageTimestamp || Math.floor(Date.now() / 1000));

    let autoReplied = false;
    let webhookStatus = null;

    // 1. Check built-in Auto-Reply Bot rules (skip for self-chat so customer welcome doesn't fire on owner notes)
    const matchedReply = (!groupMsg && !isSelfChat) ? this.matchAutoReply(cfg, rt, senderPhone || remoteJid, text) : null;
    if (matchedReply && rt.status === 'connected') {
      const personalized = matchedReply.replace(/\{name\}/g, pushName || 'عزيزي العميل');
      try {
        const sentAr = await rt.sock.sendMessage(remoteJid, { text: personalized });
        this.trackBotSentId(rt, sentAr?.key?.id);
        autoReplied = true;
        this.pushMessageLog(rt, {
          direction: 'out',
          phone: senderPhone || remoteJid,
          pushName,
          text: personalized,
          type: 'auto_reply'
        });
      } catch (err) {
        console.error(`[AUTOREPLY_ERR:${sessionId}]`, err.message);
      }
    }

    // 2. Dispatch to Project Webhook if enabled
    if (cfg.webhook_enabled && cfg.webhook_url) {
      const payload = {
        event: 'message',
        session: sessionId,
        messageId: msgId || null,
        from: senderPhone || remoteJid,
        senderPhone: senderPhone || null,
        chatId: remoteJid,
        replyJid: remoteJid,
        isGroup: groupMsg,
        isSelfChat,
        pushName,
        text,
        body: text, // whatsapp-web.js compatibility field
        messageType: type,
        autoReplied,
        timestamp
      };

      const whRes = await this.dispatchWebhook(sessionId, cfg, payload);
      webhookStatus = whRes.statusText;
      console.log(`[WEBHOOK:${sessionId}] from=${senderPhone || remoteJid} self=${isSelfChat} -> ${webhookStatus} reply=${Boolean(whRes.replyText)}`);

      // If webhook responded with { "reply": "..." }, send it automatically back to remoteJid!
      if (whRes.replyText && rt.status === 'connected') {
        try {
          const sentWh = await rt.sock.sendMessage(remoteJid, { text: whRes.replyText });
          this.trackBotSentId(rt, sentWh?.key?.id);
          this.pushMessageLog(rt, {
            direction: 'out',
            phone: senderPhone || remoteJid,
            pushName,
            text: whRes.replyText,
            type: 'webhook_reply'
          });
        } catch (err) {
          console.error(`[WEBHOOK_REPLY_ERR:${sessionId}]`, err.message);
        }
      }
    }

    this.pushMessageLog(rt, {
      id: msg.key.id,
      direction: 'in',
      phone: senderPhone || remoteJid,
      pushName,
      text: text || `[${type}]`,
      type,
      webhookStatus,
      autoReplied
    });
  }

  async dispatchWebhook(sessionId, cfg, payload) {
    const bodyStr = JSON.stringify(payload);
    const headers = {
      'Content-Type': 'application/json; charset=UTF-8',
      'Accept': 'application/json',
      'User-Agent': 'Baileys-MultiSession-Gateway/3.0',
      'X-Whatsapp-Session': sessionId
    };
    if (cfg.webhook_secret) {
      headers['X-Webhook-Secret'] = cfg.webhook_secret;
      const sig = crypto.createHmac('sha256', cfg.webhook_secret).update(bodyStr).digest('hex');
      headers['X-Webhook-Signature'] = `sha256=${sig}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(cfg.webhook_url, {
        method: 'POST',
        headers,
        body: bodyStr,
        signal: controller.signal
      });
      const rawText = await res.text();
      let replyText = null;
      try {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim() !== '') {
          replyText = parsed.reply.trim();
        }
      } catch (_) {}

      return {
        ok: res.ok,
        httpCode: res.status,
        statusText: `HTTP ${res.status}`,
        responsePreview: rawText.slice(0, 250),
        replyText
      };
    } catch (err) {
      return {
        ok: false,
        httpCode: 0,
        statusText: `ERR: ${err.name === 'AbortError' ? 'Timeout' : err.message}`,
        responsePreview: err.message,
        replyText: null
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async testWebhook(sessionId) {
    const cfg = this.configs[sessionId];
    if (!cfg || !cfg.webhook_url) {
      const err = new Error('احفظ رابط الـ Webhook أولاً قبل الاختبار.');
      err.statusCode = 400;
      throw err;
    }
    return this.dispatchWebhook(sessionId, cfg, {
      event: 'webhook_test',
      session: sessionId,
      messageId: 'TEST-' + Date.now(),
      from: '201001234567',
      senderPhone: '201001234567',
      chatId: '201001234567@s.whatsapp.net',
      replyJid: '201001234567@s.whatsapp.net',
      isGroup: false,
      pushName: 'عميل تجريبي',
      text: 'رسالة اختبار Webhook من بوابة الواتساب',
      body: 'رسالة اختبار Webhook من بوابة الواتساب',
      messageType: 'text',
      timestamp: Math.floor(Date.now() / 1000)
    });
  }

  async resolveTargetJid(rt, rawRecipient) {
    const raw = String(rawRecipient || '').trim();
    if (!raw) {
      const err = new Error('Invalid recipient phone or JID.');
      err.statusCode = 400;
      throw err;
    }

    // Direct group JID or @lid JID (from webhook replyJid / chatId)
    if (raw.endsWith('@g.us') || raw.endsWith('@lid')) {
      return { jid: raw, displayTo: raw };
    }

    const digits = this.normalizePhone(raw);
    if (!digits || digits.length < 8 || digits.length > 16) {
      const err = new Error('Invalid recipient phone number.');
      err.statusCode = 400;
      throw err;
    }

    let targetJid = jidNormalizedUser(`${digits}@s.whatsapp.net`);
    try {
      const results = await rt.sock.onWhatsApp(targetJid);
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
    }

    return { jid: targetJid, displayTo: digits };
  }

  async sendTextMessage(sessionId, rawRecipient, rawText) {
    const rt = this.sessions.get(sessionId);
    if (!rt || !rt.sock || rt.status !== 'connected') {
      const err = new Error(`جلسة الواتساب (${sessionId}) غير متصلة حالياً. يرجى مسح كود الـ QR أولاً.`);
      err.statusCode = 503;
      throw err;
    }

    const message = String(rawText || '').trim();
    if (!message) {
      const err = new Error('نص الرسالة مطلوب ولا يمكن أن يكون فارغاً.');
      err.statusCode = 400;
      throw err;
    }
    if (message.length > 4096) {
      const err = new Error('نص الرسالة يتجاوز الحد الأقصى (4096 حرفاً).');
      err.statusCode = 400;
      throw err;
    }

    const { jid, displayTo } = await this.resolveTargetJid(rt, rawRecipient);
    const sent = await rt.sock.sendMessage(jid, { text: message });
    const messageId = (sent && sent.key && sent.key.id) || null;
    this.trackBotSentId(rt, messageId);

    this.pushMessageLog(rt, {
      id: messageId,
      direction: 'out',
      phone: displayTo,
      text: message,
      type: 'text'
    });

    return {
      session: sessionId,
      to: displayTo,
      jid,
      message_id: messageId
    };
  }

  async sendMediaMessage(sessionId, { recipient, type = 'image', url, base64, caption = '', fileName = 'file', mimetype }) {
    const rt = this.sessions.get(sessionId);
    if (!rt || !rt.sock || rt.status !== 'connected') {
      const err = new Error(`جلسة الواتساب (${sessionId}) غير متصلة حالياً.`);
      err.statusCode = 503;
      throw err;
    }

    const { jid, displayTo } = await this.resolveTargetJid(rt, recipient);

    let mediaSource;
    if (base64) {
      const cleanB64 = String(base64).replace(/^data:[^;]+;base64,/, '');
      mediaSource = Buffer.from(cleanB64, 'base64');
    } else if (url) {
      const parsed = new URL(String(url));
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        const err = new Error('رابط الملف يجب أن يكون http أو https.');
        err.statusCode = 400;
        throw err;
      }
      mediaSource = { url: String(url) };
    } else {
      const err = new Error('يرجى تمرير رابط الملف (url) أو محتوى base64.');
      err.statusCode = 400;
      throw err;
    }

    let content;
    if (type === 'document') {
      content = {
        document: mediaSource,
        mimetype: mimetype || 'application/pdf',
        fileName: String(fileName || 'document.pdf'),
        caption: String(caption || '')
      };
    } else if (type === 'audio') {
      content = {
        audio: mediaSource,
        mimetype: mimetype || 'audio/mp4',
        ptt: false
      };
    } else if (type === 'video') {
      content = {
        video: mediaSource,
        caption: String(caption || '')
      };
    } else {
      content = {
        image: mediaSource,
        caption: String(caption || '')
      };
    }

    const sent = await rt.sock.sendMessage(jid, content);
    const messageId = (sent && sent.key && sent.key.id) || null;
    this.trackBotSentId(rt, messageId);

    this.pushMessageLog(rt, {
      id: messageId,
      direction: 'out',
      phone: displayTo,
      text: caption || `[${type}]`,
      type
    });

    return {
      session: sessionId,
      to: displayTo,
      jid,
      message_id: messageId
    };
  }

  async requestPairingCode(sessionId, rawPhone) {
    const rt = this.ensureSessionRuntime(sessionId);
    if (rt.status === 'connected') {
      const err = new Error('الواتساب متصل بالفعل لهذه الجلسة.');
      err.statusCode = 400;
      throw err;
    }
    if (!rt.sock) {
      await this.startSession(sessionId);
    }
    const digits = this.normalizePhone(rawPhone);
    if (!digits || digits.length < 10 || digits.length > 15) {
      const err = new Error('برجاء إدخال رقم واتساب دولي صحيح (مثال: 201001234567).');
      err.statusCode = 400;
      throw err;
    }
    const code = await rt.sock.requestPairingCode(digits);
    return {
      session: sessionId,
      phone: digits,
      pairing_code: code
    };
  }

  async logoutSession(sessionId) {
    if (!this.configs[sessionId]) {
      const err = new Error('المشروع غير موجود.');
      err.statusCode = 404;
      throw err;
    }
    const rt = this.ensureSessionRuntime(sessionId);
    await this.stopAndCleanupSocket(sessionId, true);
    this.clearAuthDir(sessionId);
    this.touchRuntime(rt, 'disconnected', null);

    setTimeout(() => {
      if (this.configs[sessionId]) {
        this.startSession(sessionId);
      }
    }, 1000);

    return {
      ok: true,
      session: sessionId,
      message: 'تم تسجيل الخروج وجاري توليد كود QR جديد.'
    };
  }

  getRecentMessages(sessionId) {
    const rt = this.sessions.get(sessionId);
    return rt ? rt.recentMessages : [];
  }
}
