#!/usr/bin/env bash
set -e

DOMAIN_NAME="${1:-api1.transyshub.tech}"

echo "=================================================="
echo " 🔒 تفعيل شهادة SSL المجانية (HTTPS) للدومين:"
echo "    ${DOMAIN_NAME}"
echo "=================================================="

# 1. Open ports 80 and 443 in UFW if active
if command -v ufw >/dev/null 2>&1; then
  if sudo ufw status | grep -q "Status: active"; then
    sudo ufw allow 80/tcp >/dev/null 2>&1 || true
    sudo ufw allow 443/tcp >/dev/null 2>&1 || true
  fi
fi

# 2. Install certbot + nginx plugin if missing
if ! command -v certbot >/dev/null 2>&1; then
  echo "[1/2] جاري تثبيت Certbot (Let's Encrypt)..."
  sudo apt-get update -y
  sudo apt-get install -y certbot python3-certbot-nginx
else
  echo "[1/2] Certbot مثبت بالفعل."
fi

# 3. Issue SSL certificate ONLY for this single domain and enable HTTP -> HTTPS redirect
echo "[2/2] جاري إصدار وتركيب شهادة SSL وتفعيل التحويل التلقائي لـ HTTPS..."
sudo certbot --nginx \
  -d "${DOMAIN_NAME}" \
  --non-interactive \
  --agree-tos \
  --register-unsafely-without-email \
  --redirect

sudo systemctl reload nginx

echo ""
echo "=================================================="
echo " ✅ تم تفعيل حماية SSL بنجاح!"
echo " • الرابط الآمن الآن: https://${DOMAIN_NAME}"
echo " • التجديد التلقائي للشهادة مفعّل عبر Certbot."
echo "=================================================="
