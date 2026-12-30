# Hostinger Deployment Guide — Swimora Website & Pool Operations ERP

This package is ready to deploy on **Hostinger** using either **Hostinger Node.js Web Apps (hPanel)** or **Hostinger VPS (Docker Compose or PM2 + Nginx)**.

> **Important:** Requires **Node.js 22.5+ (Node.js 24 LTS recommended)** because the backend uses built-in `node:sqlite`. Never upload `data/`, `storage/`, or your local `.env` with dev passwords.

---

## Option A — Hostinger hPanel Node.js Web Apps (ZIP Upload)

1. Locally run:
   ```bash
   npm run package:hostinger
   ```
   This builds `dist/`, verifies zero confidential leaks, and outputs `dist-hostinger/swimora-hostinger-deploy.zip`.
2. In **Hostinger hPanel → Websites → Add Website → Node.js Web App** (or deploy into your existing Node.js app):
   - Upload `swimora-hostinger-deploy.zip` (extract inside the app root).
   - **Node.js version:** `24` (or latest `22.x`).
   - **Install command:** `npm ci --omit=dev`
   - **Start command:** `npm start` *(runs `node server/index.mjs`)*
3. Set **Environment Variables** in hPanel (see `.env.example` for all names):
   - `NODE_ENV=production`
   - `HOST=0.0.0.0`
   - `PORT=4174` *(or leave unset if Hostinger injects `PORT` automatically)*
   - `COOKIE_SECURE=true` *(requires HTTPS)*
   - `EMBEDDED_WORKER=true` *(runs WhatsApp outbox & hold expiry every 30s automatically)*
   - `SWIMORA_SESSION_SECRET=<generate-64-char-random-hex>`
   - `SWIMORA_SECRETS_KEY=<generate-64-char-random-hex>`
   - `SWIMORA_DB_PATH=./data/swimora.sqlite`
   - `SWIMORA_STORAGE_DIR=./storage/private`
   - Optional feature flags (default **disabled** in production until ready): `ENABLE_CUSTOM_ROLES`, `ENABLE_AI_SUPPORT`, `ENABLE_CALENDLY`, `ENABLE_ONLINE_PAYMENTS`, `WHATSAPP_ATTENDANCE_REMINDER_SENDING=false`
4. Start the app and visit `https://yourdomain.com/api/health` → expect `{"ok":true,"timezone":"Asia/Kolkata",...}`.
5. **Bootstrap your first Super Admin** (no default passwords are shipped):
   - Either check the server startup log for `[SETUP] First-time Super Admin setup token: ...` and complete the form at `https://yourdomain.com/staff/login`,
   - Or run `SWIMORA_ADMIN_EMAIL=... SWIMORA_ADMIN_NAME="..." SWIMORA_ADMIN_PASSWORD="..." npm run bootstrap:admin` once over SSH.

---

## Option B — Hostinger VPS (Docker Compose)

```bash
# On your Hostinger VPS after uploading the repo or extracting the zip
cp .env.example .env
# Edit .env and set strong SWIMORA_SESSION_SECRET & SWIMORA_SECRETS_KEY
docker compose up -d --build
docker compose logs -f swimora   # Copy the one-time setup token if creating Super Admin via UI
```

SQLite (`swimora_data`) and private document uploads (`swimora_storage`) persist across container rebuilds in named Docker volumes.

---

## Option C — Hostinger VPS (PM2 + Nginx + SSL)

```bash
npm ci --omit=dev
cp .env.example .env   # Edit secrets
npm run migrate
pm2 start ecosystem.config.cjs
pm2 save && pm2 startup
```

Copy `deploy/nginx.swimora.conf` to `/etc/nginx/sites-available/swimora`, replace `yourdomain.com`, enable it, reload Nginx, and enable HTTPS via Certbot:

```bash
sudo ln -s /etc/nginx/sites-available/swimora /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d yourdomain.com -d www.yourdomain.com
```

---

## Post-Deploy Checklist

- [ ] Confirm `https://yourdomain.com/` shows the **new Swimora wordmark** on the hero header & footer, and `/staff/login` shows the dark wordmark cleanly.
- [ ] Confirm `https://yourdomain.com/staff/overview` requires login and **does not** load `/hero.mp4`.
- [ ] Confirm `https://yourdomain.com/data/swimora.sqlite` and `/storage/` return **403 Forbidden**.
- [ ] Invite named Admin, Reception, Trainer, and Finance accounts from **Settings → Staff Accounts**.
- [ ] Set up automated daily SQLite backups (`npm run backup` via cron).
- [ ] Update verified phone/email/address/WhatsApp details in `src/data/swimoraConfig.ts` before launch.
