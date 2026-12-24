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

# 2. Install dependencies (clean install from verified v7 lockfile)
echo "[2/5] جاري تثبيت وتحديث مكتبات واتساب (Baileys v7.3)..."
npm ci --omit=dev || npm install --omit=dev

# One-time clean migration from legacy v6 session_auth to Baileys v7 LID session
if [ -d "./session_auth" ] && [ ! -f "./session_auth/.v7_ready" ]; then
  echo "   🔄 تنظيف جلسة v6 القديمة لمرة واحدة لتفعيل بروتوكول واتساب الجديد v7..."
  rm -rf ./session_auth
fi
mkdir -p ./session_auth
touch ./session_auth/.v7_ready

# 3. Create .env with auto-generated strong API_KEY and an available port (avoids conflicts with other VPS apps)
find_free_port() {
  node -e '
    const net = require("net");
    const candidates = [3050, 3051, 3052, 3055, 3060, 3000];
    (async () => {
      for (const p of candidates) {
        const free = await new Promise((resolve) => {
          const s = net.createServer();
          s.once("error", () => resolve(false));
          s.once("listening", () => s.close(() => resolve(true)));
          s.listen(p, "0.0.0.0");
        });
        if (free) { console.log(p); process.exit(0); }
      }
      console.log(3050);
    })();
  '
}

pm2 delete whatsapp-api >/dev/null 2>&1 || true

if [ ! -f .env ]; then
  echo "[3/5] جاري إنشاء ملف الإعدادات .env واختيار بورت فارغ ومفتاح أمان..."
  FREE_PORT=$(find_free_port)
  GENERATED_KEY=$(node -e "console.log(require('crypto').randomBytes(24).toString('hex'))")
  cat > .env <<EOF
PORT=${FREE_PORT}
API_KEY=${GENERATED_KEY}
DEFAULT_COUNTRY_CODE=20
SESSION_DIR=./session_auth
EOF
else
  echo "[3/5] فحص البورت الحالي في .env للتأكد من عدم تعارضه مع أي مشروع آخر..."
  CURRENT_PORT=$(grep -E '^PORT=' .env | cut -d '=' -f2 | tr -d '\r')
  CURRENT_PORT=${CURRENT_PORT:-3050}
  PORT_OK=$(node -e "const net=require('net'),s=net.createServer();s.once('error',()=>console.log('BUSY'));s.once('listening',()=>s.close(()=>console.log('FREE')));s.listen(${CURRENT_PORT},'0.0.0.0');")
  if [ "$PORT_OK" = "BUSY" ]; then
    NEW_PORT=$(find_free_port)
    echo "   ⚠️ البورت ${CURRENT_PORT} مستخدم بمشروع آخر، تم النقل تلقائياً للبورت الفارغ: ${NEW_PORT}"
    sed -i "s/^PORT=.*/PORT=${NEW_PORT}/" .env
  fi
fi

PORT_VAL=$(grep -E '^PORT=' .env | cut -d '=' -f2 | tr -d '\r')
API_KEY_VAL=$(grep -E '^API_KEY=' .env | cut -d '=' -f2 | tr -d '\r')
PORT_VAL=${PORT_VAL:-3050}

# 4. Open firewall port if UFW is active
if command -v ufw >/dev/null 2>&1; then
  if sudo ufw status | grep -q "Status: active"; then
    echo "[4/5] فتح المنفذ ${PORT_VAL} في جدار الحماية UFW..."
    sudo ufw allow "${PORT_VAL}/tcp" >/dev/null 2>&1 || true
  fi
fi

# 5. Install PM2 and run service 24/7
echo "[5/5] تشغيل خدمة whatsapp-api فقط عبر PM2 لتعمل تلقائياً 24/7..."
if ! command -v pm2 >/dev/null 2>&1; then
  sudo npm install -g pm2
fi

pm2 start ecosystem.config.cjs
pm2 save

# 6. Configure isolated Nginx reverse proxy for api1.transyshub.tech ONLY (does not touch any other site)
DOMAIN_NAME="${WA_DOMAIN:-api1.transyshub.tech}"
NGINX_OK=0
if command -v nginx >/dev/null 2>&1 && [ -d /etc/nginx/sites-available ]; then
  echo "[6/6] إعداد الدومين ${DOMAIN_NAME} في Nginx (بشكل معزول تماماً بدون لمس أي موقع آخر)..."
  NGINX_AVAIL="/etc/nginx/sites-available/${DOMAIN_NAME}"
  NGINX_ENABLED="/etc/nginx/sites-enabled/${DOMAIN_NAME}"

  # Check if there is already a dedicated single-domain nginx file for api1.transyshub.tech (e.g. /etc/nginx/sites-enabled/api1)
  for f in /etc/nginx/sites-enabled/*; do
    [ -e "$f" ] || continue
    if grep -q "${DOMAIN_NAME}" "$f" 2>/dev/null; then
      SN_COUNT=$(grep -E '^\s*server_name\s+' "$f" | sed 's/server_name//g; s/;//g' | wc -w)
      if [ "$SN_COUNT" = "1" ]; then
        REAL_F=$(readlink -f "$f" 2>/dev/null || echo "$f")
        NGINX_AVAIL="$REAL_F"
        NGINX_ENABLED="$f"
        break
      fi
    fi
  done

  if [ -f "$NGINX_AVAIL" ] && grep -q "ssl_certificate" "$NGINX_AVAIL" 2>/dev/null; then
    echo "   🔒 شهادة SSL موجودة بالفعل على ${DOMAIN_NAME} — جاري تحديث البورت الداخلي فقط مع الحفاظ على HTTPS..."
    sudo sed -i "s#proxy_pass http://127.0.0.1:[0-9]*;#proxy_pass http://127.0.0.1:${PORT_VAL};#g" "$NGINX_AVAIL"
    sudo ln -sf "$NGINX_AVAIL" "$NGINX_ENABLED"
    if sudo nginx -t >/dev/null 2>&1; then
      sudo systemctl reload nginx
      NGINX_OK=1
    fi
  else
    if [ -f "$NGINX_AVAIL" ]; then
      sudo cp "$NGINX_AVAIL" "/root/${DOMAIN_NAME}.nginx.bak" 2>/dev/null || true
    fi

    sudo tee "$NGINX_AVAIL" >/dev/null <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN_NAME};

    location / {
        proxy_pass http://127.0.0.1:${PORT_VAL};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 90s;
    }
}
EOF

    sudo ln -sf "$NGINX_AVAIL" "$NGINX_ENABLED"

    if sudo nginx -t >/dev/null 2>&1; then
      sudo systemctl reload nginx
      NGINX_OK=1
      echo "   ✅ تم ربط ${DOMAIN_NAME} بالبورت الداخلي ${PORT_VAL} بنجاح!"
    else
      echo "   ⚠️ تم إلغاء ملف Nginx الجديد تلقائياً حفاظاً على إعدادات السيرفر الحالية."
      sudo rm -f "$NGINX_ENABLED"
      if [ -f "/root/${DOMAIN_NAME}.nginx.bak" ]; then
        sudo cp "/root/${DOMAIN_NAME}.nginx.bak" "$NGINX_AVAIL"
        sudo ln -sf "$NGINX_AVAIL" "$NGINX_ENABLED"
      fi
    fi
  fi

  # Auto-enable Let's Encrypt SSL if nginx block is active and not yet using SSL
  if [ "$NGINX_OK" = "1" ] && ! grep -q "ssl_certificate" "$NGINX_AVAIL" 2>/dev/null; then
    echo "   🔒 جاري تفعيل شهادة حماية SSL (HTTPS) للدومين ${DOMAIN_NAME}..."
    if ! command -v certbot >/dev/null 2>&1; then
      sudo apt-get update -y >/dev/null 2>&1 || true
      sudo apt-get install -y certbot python3-certbot-nginx >/dev/null 2>&1 || true
    fi
    if command -v certbot >/dev/null 2>&1; then
      if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
        sudo ufw allow 80/tcp >/dev/null 2>&1 || true
        sudo ufw allow 443/tcp >/dev/null 2>&1 || true
      fi
      sudo certbot --nginx -d "${DOMAIN_NAME}" --non-interactive --agree-tos --register-unsafely-without-email --redirect || true
    fi
  fi
fi

SSL_ACTIVE=0
if [ -n "${NGINX_AVAIL:-}" ] && [ -f "${NGINX_AVAIL:-}" ] && grep -q "ssl_certificate" "$NGINX_AVAIL" 2>/dev/null; then
  SSL_ACTIVE=1
fi

SERVER_IP=$(curl -4 -s --max-time 4 https://ifconfig.me || hostname -I | awk '{print $1}')

echo ""
echo "=================================================="
echo " ✅ تم تشغيل سيرفر الواتساب بنجاح!"
echo "=================================================="
echo " انسخ البيانات التالية وضعها في لوحة تحكم المتجر"
echo " (لوحة الإدارة -> ربط إشعارات الواتساب):"
echo ""
if [ "$SSL_ACTIVE" = "1" ]; then
  echo " • رابط الموقع ولوحة الـ QR : https://${DOMAIN_NAME}"
  echo " • رابط الـ API للمتجر      : https://${DOMAIN_NAME}"
elif [ "$NGINX_OK" = "1" ]; then
  echo " • رابط الموقع ولوحة الـ QR : http://${DOMAIN_NAME}"
  echo " • رابط الـ API للمتجر      : http://${DOMAIN_NAME}"
else
  echo " • رابط الـ API (VPS URL)   : http://${SERVER_IP}:${PORT_VAL}"
fi
echo " • مفتاح الأمان (API Key)   : ${API_KEY_VAL}"
echo "=================================================="
echo " يمكنك مسح QR Code مباشرة من داخل لوحة تحكم المتجر"
echo " أو عرض السجل هنا بالأمر: pm2 logs whatsapp-api"
echo "=================================================="
