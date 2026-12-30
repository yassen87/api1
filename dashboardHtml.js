export const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>بوابة واتساب متعددة المشاريع (Baileys v7)</title>
  <style>
    :root { --navy:#0D223F; --teal:#0D7A75; --bg:#F1F5F9; --border:#E2E8F0; --muted:#64748B; --blue:#1D4ED8; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:Tahoma,'Segoe UI',Arial,sans-serif; background:var(--bg); color:#0F172A; min-height:100vh; padding:20px 14px 44px; }
    .shell { max-width:1060px; margin:0 auto; }
    .card { background:#fff; border:1px solid var(--border); border-radius:16px; padding:20px; box-shadow:0 6px 22px rgba(13,34,63,.05); margin-bottom:16px; }
    .auth-card { max-width:480px; margin:60px auto; padding:26px; }
    .topbar { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:14px; }
    h1 { margin:0; font-size:20px; color:var(--navy); }
    h2 { margin:0 0 12px; font-size:16.5px; color:var(--navy); }
    .tabs { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:16px; }
    .tab { cursor:pointer; background:#fff; border:1.5px solid var(--border); color:var(--navy); border-radius:11px; padding:9px 14px; font-size:13.5px; font-weight:700; display:inline-flex; align-items:center; gap:8px; transition:.15s; }
    .tab:hover { border-color:#94A3B8; }
    .tab.active { background:var(--navy); color:#fff; border-color:var(--navy); }
    .dot { width:9px; height:9px; border-radius:50%; display:inline-block; background:#F59E0B; }
    .dot.ok { background:#22C55E; }
    .btn-add-proj { cursor:pointer; background:#E6F7F5; color:var(--teal); border:1.5px dashed var(--teal); border-radius:11px; padding:9px 14px; font-size:13.5px; font-weight:700; }
    .grid-2 { display:grid; grid-template-columns:1fr 1.15fr; gap:16px; align-items:start; }
    @media (max-width:860px) { .grid-2 { grid-template-columns:1fr; } }
    .badge { padding:4px 11px; border-radius:999px; font-size:12px; font-weight:700; display:inline-block; }
    .b-wait { background:#FEF3C7; color:#92400E; }
    .b-ok { background:#DCFCE7; color:#166534; }
    .b-err { background:#FEE2E2; color:#991B1B; }
    label { display:block; font-size:12.5px; font-weight:700; margin-bottom:5px; color:var(--navy); }
    input[type="text"], input[type="url"], input[type="password"], textarea, select {
      width:100%; padding:10px 12px; border:1.5px solid #CBD5E1; border-radius:10px; font-size:13.5px; font-family:inherit; margin-bottom:11px; background:#fff;
    }
    .check-row { display:flex; align-items:center; gap:9px; padding:9px 11px; border:1px solid var(--border); border-radius:10px; background:#F8FAFC; margin-bottom:10px; cursor:pointer; font-size:13px; font-weight:700; }
    .check-row input { width:17px; height:17px; accent-color:var(--teal); margin:0; }
    button { cursor:pointer; border:none; border-radius:10px; padding:10px 15px; font-size:13.5px; font-weight:700; font-family:inherit; transition:.15s; }
    .btn-main { background:var(--navy); color:#fff; }
    .btn-wa { background:#16A34A; color:#fff; }
    .btn-out { background:#F8FAFC; color:var(--navy); border:1.5px solid #CBD5E1; }
    .btn-red { background:#FEE2E2; color:#991B1B; }
    .qr-box { text-align:center; background:#F8FAFC; border:1.5px solid var(--border); border-radius:14px; padding:18px; margin-bottom:12px; min-height:220px; display:flex; flex-direction:column; justify-content:center; align-items:center; }
    .qr-box img { width:230px; height:230px; background:#fff; padding:10px; border-radius:12px; border:2px solid var(--teal); }
    .msg { font-size:13px; color:var(--muted); line-height:1.65; }
    .code-box { background:#0B192C; color:#E2E8F0; border-radius:11px; padding:12px; font-family:monospace; font-size:12px; direction:ltr; text-align:left; overflow-x:auto; line-height:1.6; margin-bottom:10px; }
    .toast { display:none; margin-top:10px; padding:9px 12px; border-radius:10px; font-size:12.5px; font-weight:700; }
    .rule-item { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; padding:10px 12px; border:1px solid var(--border); border-radius:10px; background:#FAFBFD; margin-bottom:8px; font-size:13px; }
    .msg-item { padding:9px 11px; border-bottom:1px solid var(--border); font-size:12.5px; display:flex; justify-content:space-between; gap:10px; }
    .msg-item:last-child { border-bottom:none; }
    .modal-bg { display:none; position:fixed; inset:0; background:rgba(7,21,41,.55); z-index:99; align-items:center; justify-content:center; padding:16px; }
    .modal-bg.open { display:flex; }
    .modal-card { background:#fff; border-radius:16px; max-width:430px; width:100%; padding:22px; }
  </style>
</head>
<body>
  <!-- Auth View -->
  <div id="auth-view" class="card auth-card">
    <h1 style="margin-bottom:8px">بوابة واتساب متعددة المشاريع (Baileys)</h1>
    <p class="msg" style="margin-top:0">أدخل مفتاح الإدارة الرئيسي (<code>API_KEY</code>) لإدارة جميع المشاريع وأرقام الواتساب والـ Webhooks على نفس الدومين:</p>
    <label>مفتاح الإدارة الرئيسي (Master API Key)</label>
    <input type="password" id="api-key-input" dir="ltr" placeholder="أدخل API_KEY هنا...">
    <button class="btn-main" style="width:100%" onclick="saveKey()">دخول للوحة المشاريع</button>
    <div id="auth-err" class="toast b-err"></div>
  </div>

  <!-- Main Multi-Project App -->
  <div id="app-view" class="shell" style="display:none">
    <div class="card" style="padding:16px 20px">
      <div class="topbar" style="margin-bottom:12px">
        <div>
          <h1>بوابة واتساب Baileys v7 — إدارة المشاريع والأرقام</h1>
          <span class="msg">كل مشروع يعمل بجلسته ورقمه المستقل على نفس الدومين بدون أي تعارض</span>
        </div>
        <div style="display:flex;gap:8px">
          <button class="btn-out" onclick="refreshAll()">تحديث الآن</button>
          <button class="btn-out" onclick="clearKey()">قفل اللوحة</button>
        </div>
      </div>

      <div class="tabs" id="project-tabs"></div>
    </div>

    <div class="grid-2">
      <!-- Column 1: QR / Status / Test Send -->
      <div>
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:8px;flex-wrap:wrap">
            <h2 style="margin:0" id="cur-proj-title">حالة الاتصال</h2>
            <span id="cur-badge" class="badge b-wait">جاري الفحص...</span>
          </div>

          <div class="qr-box">
            <div id="state-text" class="msg">جاري تحميل حالة الجلسة...</div>
            <div id="qr-wrap" style="display:none">
              <img id="qr-img" alt="WhatsApp QR">
              <p class="msg" style="color:#0F172A;font-weight:700;margin:10px 0 0">افتح واتساب ← الأجهزة المرتبطة ← ربط جهاز ← امسح الكود</p>
            </div>
            <div id="ok-wrap" style="display:none">
              <div style="font-size:34px;margin-bottom:6px">✅</div>
              <strong style="color:#166534;font-size:16px;display:block">الرقم متصل ونشط لهذا المشروع!</strong>
              <div id="ok-phone" dir="ltr" style="margin-top:6px;font-weight:700;color:var(--navy);font-size:15px"></div>
            </div>
          </div>

          <div id="pair-wrap" style="display:none;margin-bottom:12px;padding:11px;border:1px dashed #CBD5E1;border-radius:11px">
            <label>أو الربط بكود نصي بدون كاميرا (رقم دولي مثل 201001234567):</label>
            <div style="display:flex;gap:8px">
              <input type="text" id="pair-phone" dir="ltr" placeholder="201001234567" style="margin:0">
              <button class="btn-out" onclick="getPairCode()" style="white-space:nowrap">طلب الكود</button>
            </div>
            <div id="pair-code-box" dir="ltr" style="display:none;margin-top:8px;padding:8px;background:#FEF3C7;color:#92400E;border-radius:8px;text-align:center;font-weight:900;font-size:17px;letter-spacing:2px"></div>
          </div>

          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn-out" style="flex:1" onclick="sessionAction('reconnect')">تحديث / QR جديد</button>
            <button class="btn-red" onclick="if(confirm('تسجيل الخروج من رقم الواتساب الحالي لهذا المشروع؟')) sessionAction('logout')">تغيير الرقم</button>
            <button id="btn-del-proj" class="btn-red" style="display:none" onclick="deleteCurrentProject()">حذف المشروع</button>
          </div>
        </div>

        <!-- Test Send -->
        <div class="card">
          <h2>اختبار إرسال رسالة من هذا المشروع</h2>
          <label>رقم الموبايل المستلم (مثال: 01001234567)</label>
          <input type="text" id="test-phone" dir="ltr" placeholder="01001234567">
          <label>نص الرسالة</label>
          <textarea id="test-msg" rows="2">تجربة إرسال Baileys ناجحة من المشروع!</textarea>
          <button class="btn-wa" style="width:100%" onclick="sendTest()">إرسال رسالة تجريبية</button>
          <div id="test-toast" class="toast"></div>
        </div>

        <!-- Recent Messages Feed -->
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
            <h2 style="margin:0">آخر الرسائل الواردة والصادرة</h2>
            <button class="btn-out" style="padding:5px 10px;font-size:12px" onclick="loadMessages()">تحديث</button>
          </div>
          <div id="msgs-list" style="max-height:270px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;background:#FAFBFD">
            <div class="msg" style="padding:14px;text-align:center">لا توجد رسائل مسجلة في هذه الجلسة بعد.</div>
          </div>
        </div>
      </div>

      <!-- Column 2: API Credentials + Webhook + Auto-Reply Bot -->
      <div>
        <!-- API Integration Info -->
        <div class="card">
          <h2>1. بيانات ربط المشروع بالكود (API)</h2>
          <p class="msg" style="margin-top:0">استخدم هذا المسار والمفتاح في مشروعك لإرسال الرسائل النصية أو الصور/الملفات عبر Baileys:</p>

          <label>معرّف الجلسة (Session ID)</label>
          <input type="text" id="cfg-session-id" dir="ltr" readonly style="background:#F8FAFC;font-family:monospace">

          <label>مفتاح الـ API المخصص لهذا المشروع (أو استخدم المفتاح الرئيسي)</label>
          <div style="display:flex;gap:6px;margin-bottom:11px">
            <input type="text" id="cfg-proj-key" dir="ltr" readonly style="margin:0;background:#F8FAFC;font-family:monospace">
            <button class="btn-out" onclick="copyProjKey()" style="white-space:nowrap">نسخ</button>
            <button class="btn-out" onclick="regenProjKey()" style="white-space:nowrap">توليد مفتاح</button>
          </div>

          <label>روابط الإرسال الجاهزة على نفس الدومين:</label>
          <div class="code-box" id="api-snippet"></div>
        </div>

        <!-- Incoming Webhook Settings -->
        <div class="card">
          <h2>2. استقبال الرسائل الواردة (Webhook للمشروع)</h2>
          <p class="msg" style="margin-top:0">عند وصول أي رسالة واتساب لهذا الرقم، سيرسل السيرفر <code>POST JSON</code> لرابط مشروعك (وإذا رد مشروعك بـ <code>{"reply": "..."}</code> سيتم إرسال الرد للعميل تلقائياً!):</p>

          <label class="check-row">
            <input type="checkbox" id="cfg-wh-enabled">
            <span>تفعيل إرسال الرسائل الواردة إلى رابط Webhook</span>
          </label>

          <label>رابط الـ Webhook في مشروعك (POST URL)</label>
          <input type="url" id="cfg-wh-url" dir="ltr" placeholder="https://your-second-project.com/api/whatsapp/webhook">

          <label>كلمة سر التوقيع الاختيارية (X-Webhook-Secret)</label>
          <input type="text" id="cfg-wh-secret" dir="ltr" placeholder="اختياري للتحقق من المصدر">

          <label class="check-row">
            <input type="checkbox" id="cfg-ignore-groups" checked>
            <span>تجاهل رسائل المجموعات (العمل على محادثات الأفراد فقط)</span>
          </label>

          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn-main" style="flex:1" onclick="saveProjectSettings()">حفظ إعدادات الـ Webhook</button>
            <button class="btn-out" onclick="triggerTestWebhook()">اختبار الـ Webhook</button>
          </div>
          <div id="wh-toast" class="toast"></div>
        </div>

        <!-- Auto-Reply Bot -->
        <div class="card">
          <h2>3. بوت الرد التلقائي السريع (بدون كود خارجي)</h2>
          <label class="check-row">
            <input type="checkbox" id="cfg-ar-enabled" onchange="saveProjectSettings(true)">
            <span>تفعيل بوت الرد التلقائي بالكلمات المفتاحية لهذا المشروع</span>
          </label>

          <div style="background:#F8FAFC;border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:12px">
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <div>
                <label>نوع المطابقة</label>
                <select id="ar-type" onchange="toggleKwInput()">
                  <option value="contains">تحتوي الرسالة على كلمة</option>
                  <option value="exact">مطابقة تامة للكلمة</option>
                  <option value="starts_with">تبدأ الرسالة بـ</option>
                  <option value="welcome">رد ترحيبي افتراضي (كل 12 ساعة)</option>
                </select>
              </div>
              <div id="ar-kw-wrap">
                <label>الكلمة المفتاحية</label>
                <input type="text" id="ar-kw" placeholder="مثال: السعر / العنوان / السلام">
              </div>
            </div>
            <label>نص الرد التلقائي (يمكنك استخدام <code>{name}</code> لاسم العميل)</label>
            <textarea id="ar-reply" rows="2" placeholder="أهلاً بك يا {name}، كيف يمكننا مساعدتك؟"></textarea>
            <button class="btn-out" style="width:100%" onclick="addAutoReplyRule()">+ إضافة قاعدة رد تلقائي وحفظ</button>
          </div>

          <div id="ar-rules-list"></div>
        </div>
      </div>
    </div>
  </div>

  <!-- Create New Project Modal -->
  <div class="modal-bg" id="new-proj-modal" onclick="if(event.target===this) closeNewModal()">
    <div class="modal-card">
      <h2 style="margin-top:0">إضافة مشروع / رقم واتساب جديد</h2>
      <label>معرّف المشروع بالإنجليزية (Session ID بدون مسافات) *</label>
      <input type="text" id="new-proj-id" dir="ltr" placeholder="مثال: project2 أو crm-bot">
      <label>اسم المشروع التوضيحي *</label>
      <input type="text" id="new-proj-title" placeholder="مثال: مشروع العقارات / البوت الثاني">
      <div style="display:flex;gap:8px;margin-top:6px">
        <button class="btn-main" style="flex:1" onclick="createNewProject()">إنشاء وتشغيل الجلسة</button>
        <button class="btn-out" onclick="closeNewModal()">إلغاء</button>
      </div>
      <div id="new-proj-err" class="toast b-err"></div>
    </div>
  </div>

  <script>
    var KEY = localStorage.getItem('drw_wa_key') || '';
    var CURRENT_SESSION = localStorage.getItem('drw_cur_session') || 'default';
    var SESSIONS = [];
    var CUR_CONFIG = null;
    var pollTimer = null;

    function esc(s) {
      var d = document.createElement('div');
      d.textContent = s == null ? '' : String(s);
      return d.innerHTML;
    }

    function showToast(id, text, ok) {
      var el = document.getElementById(id);
      if (!el) return;
      el.style.display = 'block';
      el.className = 'toast ' + (ok ? 'b-ok' : 'b-err');
      el.textContent = text;
    }

    function apiFetch(url, opts) {
      opts = opts || {};
      opts.headers = Object.assign({ 'X-Api-Key': KEY, 'Content-Type': 'application/json' }, opts.headers || {});
      return fetch(url, opts).then(function(r) {
        return r.json().then(function(d) { return { status: r.status, data: d }; });
      });
    }

    function saveKey() {
      var val = (document.getElementById('api-key-input').value || '').trim();
      if (!val) return;
      KEY = val;
      loadAllSessions(true);
    }

    function clearKey() {
      localStorage.removeItem('drw_wa_key');
      KEY = '';
      if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
      document.getElementById('app-view').style.display = 'none';
      document.getElementById('auth-view').style.display = 'block';
    }

    function loadAllSessions(fromLogin) {
      if (!KEY) return;
      apiFetch('/sessions').then(function(res) {
        if (res.status === 401 || res.status === 403) {
          if (fromLogin) showToast('auth-err', 'مفتاح الإدارة الرئيسي (API_KEY) غير صحيح.', false);
          clearKey();
          return;
        }
        localStorage.setItem('drw_wa_key', KEY);
        document.getElementById('auth-view').style.display = 'none';
        document.getElementById('app-view').style.display = 'block';

        SESSIONS = (res.data && res.data.sessions) || [];
        if (!SESSIONS.some(function(s){ return s.id === CURRENT_SESSION; })) {
          CURRENT_SESSION = 'default';
        }
        renderTabs();
        renderCurrentStatus();
        if (fromLogin || !CUR_CONFIG || CUR_CONFIG.id !== CURRENT_SESSION) {
          loadSessionConfig();
        }
        loadMessages();

        if (!pollTimer) {
          pollTimer = setInterval(function() {
            refreshStatusOnly();
          }, 4500);
        }
      }).catch(function() {
        if (fromLogin) showToast('auth-err', 'تعذر الاتصال بالسيرفر.', false);
      });
    }

    function refreshStatusOnly() {
      if (!KEY) return;
      apiFetch('/sessions').then(function(res) {
        if (res.status === 200 && res.data && res.data.sessions) {
          SESSIONS = res.data.sessions;
          renderTabs();
          renderCurrentStatus();
        }
      }).catch(function(){});
    }

    function refreshAll() {
      loadAllSessions(false);
      loadSessionConfig();
      loadMessages();
    }

    function selectSession(id) {
      CURRENT_SESSION = id;
      localStorage.setItem('drw_cur_session', id);
      document.getElementById('pair-code-box').style.display = 'none';
      document.getElementById('test-toast').style.display = 'none';
      document.getElementById('wh-toast').style.display = 'none';
      renderTabs();
      renderCurrentStatus();
      loadSessionConfig();
      loadMessages();
    }

    function renderTabs() {
      var wrap = document.getElementById('project-tabs');
      var html = '';
      SESSIONS.forEach(function(s) {
        var active = s.id === CURRENT_SESSION ? ' active' : '';
        var dotCls = s.connected ? 'dot ok' : 'dot';
        html += '<button class="tab' + active + '" onclick="selectSession(\\'' + esc(s.id) + '\\')">'
             + '<span class="' + dotCls + '"></span>'
             + '<span>' + esc(s.title) + ' (' + esc(s.id) + ')</span>'
             + '</button>';
      });
      html += '<button class="btn-add-proj" onclick="openNewModal()">+ إضافة مشروع / رقم جديد</button>';
      wrap.innerHTML = html;
    }

    function renderCurrentStatus() {
      var s = SESSIONS.find(function(x){ return x.id === CURRENT_SESSION; });
      if (!s) return;
      document.getElementById('cur-proj-title').textContent = 'الاتصال: ' + s.title;
      document.getElementById('btn-del-proj').style.display = (s.id === 'default' || s.id === 'hr') ? 'none' : 'inline-block';

      var badge = document.getElementById('cur-badge');
      var stText = document.getElementById('state-text');
      var qrWrap = document.getElementById('qr-wrap');
      var okWrap = document.getElementById('ok-wrap');
      var pairWrap = document.getElementById('pair-wrap');

      qrWrap.style.display = 'none';
      okWrap.style.display = 'none';

      if (s.connected) {
        badge.className = 'badge b-ok';
        badge.textContent = 'متصل ونشط ✓';
        stText.style.display = 'none';
        okWrap.style.display = 'block';
        pairWrap.style.display = 'none';
        document.getElementById('ok-phone').textContent = (s.phone ? '+' + s.phone : '') + (s.name ? ' (' + s.name + ')' : '');
      } else if (s.status === 'qr_ready' && s.qr_data_url && s.qr_data_url.indexOf('data:image/') === 0) {
        badge.className = 'badge b-wait';
        badge.textContent = 'بانتظار مسح QR';
        stText.style.display = 'none';
        document.getElementById('qr-img').src = s.qr_data_url;
        qrWrap.style.display = 'block';
        pairWrap.style.display = 'block';
      } else {
        badge.className = 'badge b-wait';
        badge.textContent = 'جاري التهيئة...';
        stText.style.display = 'block';
        stText.textContent = 'جاري تجهيز جلسة Baileys وتوليد كود الـ QR لهذا المشروع...';
        pairWrap.style.display = 'block';
      }
    }

    function loadSessionConfig() {
      apiFetch('/sessions/' + encodeURIComponent(CURRENT_SESSION) + '/config').then(function(res) {
        if (!res.data || !res.data.ok) return;
        CUR_CONFIG = res.data.config;
        document.getElementById('cfg-session-id').value = CUR_CONFIG.id;
        document.getElementById('cfg-proj-key').value = CUR_CONFIG.project_api_key || '(يستخدم المفتاح الرئيسي — اضغط توليد مفتاح لإنشاء مفتاح خاص)';
        document.getElementById('cfg-wh-enabled').checked = Boolean(CUR_CONFIG.webhook_enabled);
        document.getElementById('cfg-wh-url').value = CUR_CONFIG.webhook_url || '';
        document.getElementById('cfg-wh-secret').value = CUR_CONFIG.webhook_secret || '';
        document.getElementById('cfg-ignore-groups').checked = CUR_CONFIG.ignore_groups !== false;
        document.getElementById('cfg-ar-enabled').checked = Boolean(CUR_CONFIG.auto_reply_enabled);

        var origin = window.location.origin;
        var keyShown = CUR_CONFIG.project_api_key || 'YOUR_API_KEY';
        document.getElementById('api-snippet').textContent =
          'POST ' + origin + '/sessions/' + CUR_CONFIG.id + '/send\\n' +
          'Header: X-Api-Key: ' + keyShown + '\\n' +
          'Body  : { "phone": "01001234567", "message": "مرحباً!" }\\n\\n' +
          '// متوافق أيضاً مع معاملات whatsapp-web.js (chatId / number / body)\\n' +
          '// ولإرسال صورة أو ملف PDF: POST ' + origin + '/sessions/' + CUR_CONFIG.id + '/send-media';

        renderAutoReplyRules();
      });
    }

    function renderAutoReplyRules() {
      var list = (CUR_CONFIG && CUR_CONFIG.auto_replies) || [];
      var box = document.getElementById('ar-rules-list');
      if (!list.length) {
        box.innerHTML = '<div class="msg" style="text-align:center;padding:8px">لا توجد قواعد رد تلقائي مضافة لهذا المشروع بعد.</div>';
        return;
      }
      var labels = {
        contains: 'يحتوي على',
        exact: 'مطابقة تامة',
        starts_with: 'يبدأ بـ',
        welcome: 'ترحيب تلقائي'
      };
      box.innerHTML = list.map(function(r, idx) {
        return '<div class="rule-item">'
          + '<div><strong>[' + esc(labels[r.match_type] || r.match_type) + ']</strong> '
          + (r.match_type === 'welcome' ? '<em>أي رسالة جديدة</em>' : '<code>' + esc(r.keyword) + '</code>')
          + '<div class="msg" style="color:#0F172A;margin-top:3px">← ' + esc(r.reply) + '</div></div>'
          + '<button class="btn-red" style="padding:5px 10px;font-size:12px" onclick="removeRule(' + idx + ')">حذف</button>'
          + '</div>';
      }).join('');
    }

    function toggleKwInput() {
      var t = document.getElementById('ar-type').value;
      document.getElementById('ar-kw-wrap').style.visibility = t === 'welcome' ? 'hidden' : 'visible';
    }

    function addAutoReplyRule() {
      if (!CUR_CONFIG) return;
      var t = document.getElementById('ar-type').value;
      var kw = (document.getElementById('ar-kw').value || '').trim();
      var rp = (document.getElementById('ar-reply').value || '').trim();
      if (!rp || (t !== 'welcome' && !kw)) {
        return alert('يرجى إدخال الكلمة المفتاحية ونص الرد.');
      }
      CUR_CONFIG.auto_replies = CUR_CONFIG.auto_replies || [];
      CUR_CONFIG.auto_replies.push({ match_type: t, keyword: kw, reply: rp, enabled: true });
      document.getElementById('ar-kw').value = '';
      document.getElementById('ar-reply').value = '';
      document.getElementById('cfg-ar-enabled').checked = true;
      saveProjectSettings(true);
    }

    function removeRule(idx) {
      if (!CUR_CONFIG || !CUR_CONFIG.auto_replies) return;
      CUR_CONFIG.auto_replies.splice(idx, 1);
      saveProjectSettings(true);
    }

    function saveProjectSettings(silent) {
      if (!CUR_CONFIG) return;
      var body = {
        webhook_enabled: document.getElementById('cfg-wh-enabled').checked,
        webhook_url: (document.getElementById('cfg-wh-url').value || '').trim(),
        webhook_secret: (document.getElementById('cfg-wh-secret').value || '').trim(),
        ignore_groups: document.getElementById('cfg-ignore-groups').checked,
        auto_reply_enabled: document.getElementById('cfg-ar-enabled').checked,
        auto_replies: CUR_CONFIG.auto_replies || []
      };
      apiFetch('/sessions/' + encodeURIComponent(CURRENT_SESSION) + '/config', {
        method: 'POST',
        body: JSON.stringify(body)
      }).then(function(res) {
        if (res.data && res.data.ok) {
          CUR_CONFIG = res.data.config;
          renderAutoReplyRules();
          if (!silent) showToast('wh-toast', 'تم حفظ إعدادات المشروع بنجاح ✓', true);
        } else {
          showToast('wh-toast', (res.data && res.data.error) || 'فشل الحفظ', false);
        }
      });
    }

    function regenProjKey() {
      if (!confirm('توليد مفتاح API جديد مخصص لهذا المشروع؟')) return;
      apiFetch('/sessions/' + encodeURIComponent(CURRENT_SESSION) + '/config', {
        method: 'POST',
        body: JSON.stringify({ regenerate_key: true })
      }).then(function(res) {
        if (res.data && res.data.ok) {
          loadSessionConfig();
        }
      });
    }

    function copyProjKey() {
      var val = CUR_CONFIG && CUR_CONFIG.project_api_key;
      if (!val) return alert('اضغط "توليد مفتاح" أولاً لإنشاء مفتاح مخصص لهذا المشروع.');
      navigator.clipboard && navigator.clipboard.writeText(val);
      alert('تم نسخ مفتاح المشروع!');
    }

    function triggerTestWebhook() {
      showToast('wh-toast', 'جاري إرسال طلب اختبار للـ Webhook...', true);
      apiFetch('/sessions/' + encodeURIComponent(CURRENT_SESSION) + '/test-webhook', { method: 'POST' })
        .then(function(res) {
          if (res.data && res.data.ok) {
            showToast('wh-toast', 'نجح الاتصال بالـ Webhook (' + res.data.statusText + ') ✓', true);
          } else {
            showToast('wh-toast', 'فشل اختبار الـ Webhook: ' + ((res.data && (res.data.error || res.data.statusText)) || 'خطأ'), false);
          }
        });
    }

    function sessionAction(act) {
      apiFetch('/sessions/' + encodeURIComponent(CURRENT_SESSION) + '/' + act, { method: 'POST' })
        .then(function() { setTimeout(refreshStatusOnly, 1200); });
    }

    function getPairCode() {
      var ph = (document.getElementById('pair-phone').value || '').trim();
      if (!ph) return;
      var box = document.getElementById('pair-code-box');
      box.style.display = 'block';
      box.textContent = 'جاري طلب الكود...';
      apiFetch('/sessions/' + encodeURIComponent(CURRENT_SESSION) + '/pair-code', {
        method: 'POST',
        body: JSON.stringify({ phone: ph })
      }).then(function(res) {
        var d = res.data || {};
        box.textContent = (d.ok && d.pairing_code) ? ('كود الربط: ' + d.pairing_code) : (d.error || 'فشل طلب الكود');
      });
    }

    function sendTest() {
      var ph = (document.getElementById('test-phone').value || '').trim();
      var msg = (document.getElementById('test-msg').value || '').trim();
      if (!ph || !msg) return showToast('test-toast', 'أدخل الرقم والرسالة أولاً', false);
      showToast('test-toast', 'جاري الإرسال...', true);
      apiFetch('/sessions/' + encodeURIComponent(CURRENT_SESSION) + '/send', {
        method: 'POST',
        body: JSON.stringify({ phone: ph, message: msg })
      }).then(function(res) {
        var d = res.data || {};
        if (d.ok) {
          showToast('test-toast', 'تم الإرسال بنجاح إلى ' + d.to + ' ✓', true);
          loadMessages();
        } else {
          showToast('test-toast', 'فشل الإرسال: ' + (d.error || 'تأكد من مسح الـ QR'), false);
        }
      });
    }

    function loadMessages() {
      apiFetch('/sessions/' + encodeURIComponent(CURRENT_SESSION) + '/messages').then(function(res) {
        var list = (res.data && res.data.messages) || [];
        var box = document.getElementById('msgs-list');
        if (!list.length) {
          box.innerHTML = '<div class="msg" style="padding:14px;text-align:center">لا توجد رسائل مسجلة في هذه الجلسة بعد.</div>';
          return;
        }
        box.innerHTML = list.map(function(m) {
          var dirBadge = m.direction === 'in'
            ? '<span class="badge b-wait">واردة ↙</span>'
            : '<span class="badge b-ok">صادرة ↗</span>';
          var extra = m.webhookStatus ? ' · <small>Webhook: ' + esc(m.webhookStatus) + '</small>' : '';
          return '<div class="msg-item">'
            + '<div>' + dirBadge + ' <strong dir="ltr">' + esc(m.phone) + '</strong>'
            + (m.pushName ? ' (' + esc(m.pushName) + ')' : '') + extra
            + '<div style="margin-top:4px;color:#0F172A">' + esc(m.text) + '</div></div>'
            + '<small style="color:var(--muted);white-space:nowrap" dir="ltr">' + esc((m.time || '').slice(11, 19)) + '</small>'
            + '</div>';
        }).join('');
      });
    }

    function openNewModal() {
      document.getElementById('new-proj-id').value = '';
      document.getElementById('new-proj-title').value = '';
      document.getElementById('new-proj-err').style.display = 'none';
      document.getElementById('new-proj-modal').classList.add('open');
    }

    function closeNewModal() {
      document.getElementById('new-proj-modal').classList.remove('open');
    }

    function createNewProject() {
      var id = (document.getElementById('new-proj-id').value || '').trim().toLowerCase();
      var title = (document.getElementById('new-proj-title').value || '').trim();
      if (!id || !title) return showToast('new-proj-err', 'أدخل معرّف المشروع والاسم.', false);

      apiFetch('/sessions', {
        method: 'POST',
        body: JSON.stringify({ id: id, title: title })
      }).then(function(res) {
        if (res.data && res.data.ok) {
          closeNewModal();
          CURRENT_SESSION = id;
          localStorage.setItem('drw_cur_session', id);
          loadAllSessions(false);
          loadSessionConfig();
        } else {
          showToast('new-proj-err', (res.data && res.data.error) || 'تعذر إنشاء المشروع', false);
        }
      });
    }

    function deleteCurrentProject() {
      if (CURRENT_SESSION === 'default') return;
      if (!confirm('حذف المشروع (' + CURRENT_SESSION + ') وفصل رقم الواتساب الخاص به نهائياً؟')) return;
      apiFetch('/sessions/' + encodeURIComponent(CURRENT_SESSION), { method: 'DELETE' })
        .then(function(res) {
          if (res.data && res.data.ok) {
            CURRENT_SESSION = 'default';
            localStorage.setItem('drw_cur_session', 'default');
            loadAllSessions(false);
            loadSessionConfig();
          }
        });
    }

    if (KEY) {
      document.getElementById('api-key-input').value = KEY;
      loadAllSessions(false);
    }
  </script>
</body>
</html>`;
