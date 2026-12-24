#!/usr/bin/env bash
set -e

echo "=================================================="
echo "  تثبيت وتشغيل سيرفر واتساب متجر الدراويش (VPS)  "
echo "=================================================="

# 1. Install Node.js 20 if missing
if ! command -v node >/dev/null 2>&1; then
  echo "[1/5] جاري تثبيت Node.js 20..."
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
else
  echo "[1/5] Node.js مثبت بالفعل: $(node -v)"
fi

# 2. Install dependencies
echo "[2/5] جاري تثبيت مكتبات المشروع..."
npm install --omit=dev

# 3. Create .env with auto-generated strong API_KEY if not present
if [ ! -f .env ]; then
  echo "[3/5] جاري إنشاء ملف الإعدادات .env ومفتاح الأمان..."
  GENERATED_KEY=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
  cat > .env <<EOF
PORT=3000
API_KEY=${GENERATED_KEY}
DEFAULT_COUNTRY_CODE=20
SESSION_DIR=./session_auth
EOF
else
  echo "[3/5] ملف .env موجود بالفعل."
fi

PORT_VAL=$(grep -E '^PORT=' .env | cut -d '=' -f2 | tr -d '\r')
API_KEY_VAL=$(grep -E '^API_KEY=' .env | cut -d '=' -f2 | tr -d '\r')
PORT_VAL=${PORT_VAL:-3000}

# 4. Open firewall port if UFW is active
if command -v ufw >/dev/null 2>&1; then
  if sudo ufw status | grep -q "Status: active"; then
    echo "[4/5] فتح المنفذ ${PORT_VAL} في جدار الحماية UFW..."
    sudo ufw allow "${PORT_VAL}/tcp" >/dev/null 2>&1 || true
  fi
fi

# 5. Install PM2 and run service 24/7
echo "[5/5] تشغيل الخدمة عبر PM2 لتعمل تلقائياً 24/7..."
if ! command -v pm2 >/dev/null 2>&1; then
  sudo npm install -g pm2
fi

pm2 delete whatsapp-api >/dev/null 2>&1 || true
pm2 start ecosystem.config.cjs
pm2 save

SERVER_IP=$(curl -4 -s --max-time 4 https://ifconfig.me || hostname -I | awk '{print $1}')

echo ""
echo "=================================================="
echo " ✅ تم تشغيل سيرفر الواتساب بنجاح!"
echo "=================================================="
echo " انسخ البيانات التالية وضعها في لوحة تحكم المتجر"
echo " (لوحة الإدارة -> ربط إشعارات الواتساب):"
echo ""
echo " • رابط الـ API (VPS URL) : http://${SERVER_IP}:${PORT_VAL}"
echo " • مفتاح الأمان (API Key) : ${API_KEY_VAL}"
echo "=================================================="
echo " يمكنك مسح QR Code مباشرة من داخل لوحة تحكم المتجر"
echo " أو عرض السجل هنا بالأمر: pm2 logs whatsapp-api"
echo "=================================================="
