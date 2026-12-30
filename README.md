# بوابة واتساب متعددة المشاريع (Baileys v7.3) — `api1`

بوابة Node.js خفيفة وعالية الأداء مبنية على **`@whiskeysockets/baileys` v7.3** (بديل خفيف وسريع جداً لـ `whatsapp-web.js` بدون متصفح Chromium)، تدعم تشغيل **عدة مشاريع وأرقام واتساب مستقلة على نفس الدومين ونفس السيرفر**، مع دعم الإرسال، الصور/الملفات، الـ **Webhook** لاستقبال الرسائل الواردة، و**بوت الرد التلقائي**.

---

## 1. التحديث على الـ VPS (بدون فقدان جلسة متجر الدراويش الحالية)

```bash
cd /var/www/html/api1
git fetch origin main && git reset --hard origin/main && chmod +x install.sh enable-ssl.sh && ./install.sh
```

- جلسة **متجر الدراويش (`default`)** تظل متصلة كما هي في `./session_auth` بدون الحاجة لإعادة مسح الـ QR.
- أي مشروع جديد تضيفه من اللوحة يُحفظ بشكل مستقل في `./sessions/<project_id>` مع إعداداته في `./sessions_config.json`.

---

## 2. إضافة مشروع ثاني برقم واتساب مستقل على نفس الدومين

1. افتح لوحة البوابة على المتصفح: `https://api1.transyshub.tech` وأدخل مفتاح الإدارة الرئيسي (`API_KEY`).
2. اضغط زر **`+ إضافة مشروع / رقم جديد`** في أعلى الصفحة، وأدخل معرّف المشروع (مثلاً `project2`) واسمه.
3. امسح كود الـ **QR** الخاص بالرقم الثاني مباشرة من التبويب الجديد.
4. سيظهر لك **مفتاح API مخصص للمشروع الثاني (`wa_...`)** لتربط به المشروع الثاني بأمان تام.

---

## 3. إرسال الرسائل من المشروع الثاني (متوافق مع معاملات `whatsapp-web.js`)

يمكنك الإرسال إلى `POST https://api1.transyshub.tech/sessions/project2/send` (أو حتى `POST https://api1.transyshub.tech/send` مباشرة عند تمرير مفتاح المشروع المخصص في `X-Api-Key`!):

```javascript
// مثال Node.js (بديل مباشر لـ whatsapp-web.js)
await fetch('https://api1.transyshub.tech/sessions/project2/send', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Api-Key': 'wa_YOUR_PROJECT2_KEY'
  },
  body: JSON.stringify({
    phone: '01001234567', // يقبل أيضاً chatId: "201001234567@c.us" أو number أو to
    message: 'مرحباً بك من المشروع الثاني عبر Baileys!' // يقبل أيضاً body أو text
  })
});
```

### إرسال صورة أو ملف PDF (`/send-media`)
```json
POST https://api1.transyshub.tech/sessions/project2/send-media
{
  "phone": "01001234567",
  "type": "document",
  "url": "https://example.com/invoice.pdf",
  "fileName": "invoice.pdf",
  "caption": "فاتورة الطلب"
}
```

---

## 4. استقبال الرسائل الواردة والرد التلقائي (Webhook + Auto-Reply Bot)

من تبويب المشروع الثاني في `https://api1.transyshub.tech`:
1. **بوت الرد التلقائي المدمج**: أضف كلمات مفتاحية (تحتوي على / مطابقة تامة / تبدأ بـ / رسالة ترحيب تلقائية) وسيرد السيرفر تلقائياً بدون كود خارجي.
2. **Webhook لمشروعك الثاني**: ضع رابط مشروعك (مثلاً `https://project2.com/api/whatsapp-webhook`). عند وصول أي رسالة، سيرسل السيرفر `POST JSON`:
   ```json
   {
     "event": "message",
     "session": "project2",
     "from": "201001234567",
     "chatId": "201001234567@s.whatsapp.net",
     "replyJid": "201001234567@s.whatsapp.net",
     "pushName": "أحمد",
     "text": "السلام عليكم",
     "body": "السلام عليكم",
     "messageType": "text",
     "timestamp": 1735516800
   }
   ```
   - **ميزة الرد الفوري من الـ Webhook**: إذا أرجع مشروعك استجابة JSON تحتوي على `{"reply": "وعليكم السلام! كيف نساعدك؟"}`، ستقوم البوابة بإرسال هذا الرد للعميل على واتساب فوراً!
