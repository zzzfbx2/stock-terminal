#!/bin/bash
# Stock Terminal Production Deployment Script
# Target: root@<YOUR_SERVER_IP> (Ubuntu/Debian)
# Run this ON THE SERVER after uploading the code
#
# Required environment variables (set before invoking this script):
#   SERVER_IP        — public IP / hostname of the target server
#   MASSIVE_API_KEY  — Polygon.io / Massive API key

set -e

: "${SERVER_IP:?SERVER_IP environment variable is required}"
: "${MASSIVE_API_KEY:?MASSIVE_API_KEY environment variable is required}"

echo "=== Stock Terminal Deployment ==="

# 1. System packages
echo "[1/8] Installing system packages..."
apt-get update -qq
apt-get install -y -qq nginx python3 python3-pip python3-venv curl git > /dev/null 2>&1

# 2. Install Node.js 20 via NodeSource
echo "[2/8] Installing Node.js 20..."
if ! command -v node &> /dev/null || [[ $(node -v) != v20* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash - > /dev/null 2>&1
  apt-get install -y -qq nodejs > /dev/null 2>&1
fi
echo "  Node $(node -v), npm $(npm -v)"

# 3. Create app directory
echo "[3/8] Setting up application..."
APP_DIR=/opt/stock-terminal
mkdir -p $APP_DIR

# Copy code (assumes code is at /tmp/stock-terminal)
if [ -d /tmp/stock-terminal ]; then
  cp -r /tmp/stock-terminal/* $APP_DIR/
else
  echo "  ERROR: Upload code to /tmp/stock-terminal first!"
  echo "  From your Mac run: scp -r stock-terminal/ root@${SERVER_IP}:/tmp/stock-terminal/"
  exit 1
fi

# 4. Backend setup
echo "[4/8] Setting up backend..."
cd $APP_DIR/backend
python3 -m venv venv
source venv/bin/activate
pip install --upgrade pip > /dev/null 2>&1
pip install -r requirements.txt > /dev/null 2>&1

# Create .env from environment (key is passed in, never hardcoded)
cat > .env << ENVEOF
MASSIVE_API_KEY=${MASSIVE_API_KEY}
ENVEOF
chmod 600 .env

deactivate

# 5. Frontend setup
echo "[5/8] Building frontend..."
cd $APP_DIR/frontend
npm install --production=false > /dev/null 2>&1
npm run build

# 6. Systemd services
echo "[6/8] Creating systemd services..."

cat > /etc/systemd/system/stock-backend.service << 'EOF'
[Unit]
Description=Stock Terminal Backend (FastAPI)
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/stock-terminal/backend
Environment=PATH=/opt/stock-terminal/backend/venv/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=/opt/stock-terminal/backend/venv/bin/uvicorn main:app --host 127.0.0.1 --port 8000 --workers 2
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/stock-frontend.service << 'EOF'
[Unit]
Description=Stock Terminal Frontend (Next.js)
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/stock-terminal/frontend
ExecStart=/usr/bin/npm start -- -p 3003
Restart=always
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable stock-backend stock-frontend
systemctl restart stock-backend
systemctl restart stock-frontend

# 7. Nginx config
echo "[7/8] Configuring nginx..."

cat > /etc/nginx/sites-available/stock-terminal << EOF
server {
    listen 80;
    server_name ${SERVER_IP};

    # Frontend
    location / {
        proxy_pass http://127.0.0.1:3003;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    # Backend API
    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    }

    # WebSocket
    location /ws {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_read_timeout 86400;
    }
}
EOF

ln -sf /etc/nginx/sites-available/stock-terminal /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl restart nginx

# 8. Verify
echo "[8/8] Verifying deployment..."
sleep 3
echo ""
echo "Backend:  $(systemctl is-active stock-backend)"
echo "Frontend: $(systemctl is-active stock-frontend)"
echo "Nginx:    $(systemctl is-active nginx)"
echo ""
echo "=== Deployment complete! ==="
echo "Visit: http://${SERVER_IP}"
