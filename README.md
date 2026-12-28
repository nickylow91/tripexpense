# TripExpense

A mobile-friendly, self-hosted group travel expense and shared pool tracker inspired by Tricount — packaged as a lightweight single-container Docker app built for **ARM64** (Raspberry Pi, Oracle ARM, Apple Silicon, NAS) and **AMD64** on default port **`4000`**.

## Features

- **Group Travel Expense Tracking**: Log what each expense was for, choose from **12 visual receipt category icons** (Food, Drinks, Transport, Flight, Stay, Activities, Tickets, Groceries, Shopping, Fuel, Health, Other), record amount, exact **date & time**, notes, payer (member or **Shared Pool**), and **Equal / Exact / Shares** splits with integer-cent math.
- **Per-Expense Currencies & Fixed Exchange Rates**: Record expenses in any currency (20+ travel currencies) while automatically converting totals and splits into the trip's main currency. Define agreed fixed exchange rates per trip (`1 JPY = 0.0300 MYR`, etc.) and optionally recalculate existing expenses when updating a rate.
- **Shared Money Pool**: Record cash deposits into and refunds from the trip's shared pool, monitor remaining pool balance in real time, and track each member's net contribution.
- **Instant Camera & Gallery Receipt Uploads**: Tap **Take Photo** (`capture="environment"`) for instant mobile camera capture or **Gallery / File** to pick an existing photo, with live thumbnail preview, client-side downscaling, magic-byte validation, `/data/uploads/` persistence, and full-screen lightbox viewing.
- **Member Roles, Guest Replacement, Email Invitations & Admin SMTP**: Every member login is required to sign in. Assign per-trip **Write** or **Read Only** permissions (plus optional unlinked **Guest** participants). Admins can assign a newly created user account to replace existing guest member(s) directly (preserving all past expenses, splits, pool deposits, and balances), configure **SMTP server settings** (credentials encrypted at rest with AES-256-GCM) under **Admin → SMTP Email**, send 7-day invitation emails (`/?invite=<token>`), or copy invite links directly.
- **First-Run Web Setup**: No hardcoded passwords or required secret env vars — on first visit, the web app prompts you directly to set the administrator username and password.
- **Balances & Settlement Engine**: Deterministic integer-cent math with a minimal transfer plan covering both **Member → Member** settlements and **Shared Pool → Member** refunds (or top-ups if overdrawn).
- **CSV Export**: Download a spreadsheet-safe UTF-8 CSV ledger including original currency, original amount, exchange rate, and converted trip currency amount.
- **Zero Native Addons**: Built with Node.js 22's built-in `node:sqlite`, `node:crypto` (`scrypt` + AES-256-GCM + opaque hashed sessions), and pure-JS `nodemailer` for fast, reliable `linux/arm64` and `linux/amd64` Docker builds.

---

## Quick Start (Docker Compose)

```bash
git clone https://github.com/nickylow91/tripexpense.git
cd tripexpense
docker compose up -d --build
```

Open **`http://<your-server-ip>:4000`** in your browser. On first launch, you will be asked to set your admin password directly on the web app.

---

## Deploy with Portainer (ARM64 / AMD64)

### Option A: Portainer Web Editor (Pre-built Multi-Arch Image)

1. In **Portainer**, go to **Stacks → Add stack**.
2. Name the stack `tripexpense`.
3. Choose **Web editor** and paste the contents of [`docker-compose.portainer.yml`](./docker-compose.portainer.yml):

```yaml
services:
  tripexpense:
    image: ghcr.io/nickylow91/tripexpense:latest
    container_name: tripexpense
    restart: unless-stopped
    ports:
      - "4000:4000"
    environment:
      PORT: "4000"
      DATA_DIR: /data
      COOKIE_SECURE: "auto"
      TZ: "Asia/Kuala_Lumpur"
    volumes:
      - tripexpense_data:/data

volumes:
  tripexpense_data:
```

4. Click **Deploy the stack** and browse to `http://<portainer-host-ip>:4000`.

> **Note for GHCR:** After the first GitHub Actions `Build and Publish Docker Image` run completes, if your package on GitHub is set to private, either make `ghcr.io/nickylow91/tripexpense` public in GitHub Packages settings or add a GitHub Registry credential in Portainer.

### Option B: Portainer Git Repository Stack (Build Locally on Your ARM64 Host)

1. In **Portainer**, go to **Stacks → Add stack**.
2. Select **Repository**.
3. Repository URL: `https://github.com/nickylow91/tripexpense`
4. Reference: `refs/heads/main`
5. Compose path: `docker-compose.yml`
6. Click **Deploy the stack**. Portainer builds the image natively for your ARM64 host using zero native C++ addons.

---

## First-Run Admin Setup & Access Levels

1. Visit `http://<host>:4000` after starting the container.
2. You are greeted with the **Set up administrator account** screen. Enter your username (default `admin`), display name, and password (min 8 characters).
3. Once signed in, click **Admin** in the top navigation to configure **SMTP Email** settings (optional) and create/invite member accounts with default **Write** or **Read Only** access.
4. Create a trip and add registered users (overriding their trip-level access to **Write** or **Read Only** as needed), invite new users directly by email, or add **Guest** participants who don't need a login.

---

## Persistence & Backups

All application data lives inside the single `/data` volume:

- `/data/tripexpense.db` — SQLite database (users, sessions, trips, fixed exchange rates, expenses, splits, pool history, settlements, SMTP settings, invitations)
- `/data/uploads/` — Uploaded receipt photos
- `/data/.app_secret` — Auto-generated encryption key for SMTP credentials (unless `APP_SECRET` env var is set)

Back up the `tripexpense_data` Docker volume to preserve your complete expense history, receipts, and encrypted SMTP settings.

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Port the HTTP server listens on inside the container |
| `DATA_DIR` | `/data` | Directory holding `tripexpense.db`, `uploads/`, and `.app_secret` |
| `APP_SECRET` | auto-generated | Optional secret used to encrypt SMTP passwords at rest (otherwise stored in `${DATA_DIR}/.app_secret`) |
| `COOKIE_SECURE` | `auto` | `auto` uses `Secure` cookies only over HTTPS (works on plain HTTP LAN `http://<ip>:4000` AND HTTPS reverse proxies). Set `true` or `false` to override |
| `SESSION_TTL_DAYS` | `30` | Login session duration in days |
| `TZ` | system | Container timezone (e.g., `Asia/Kuala_Lumpur`) |

---

## Local Development

Requires **Node.js >= 22.5**.

```bash
# Install dependencies
npm run install:all

# Run backend API tests
npm test

# Terminal 1: start backend API on :4000
npm run dev:server

# Terminal 2: start Vite frontend dev server on :5173 (proxies /api -> :4000)
npm run dev:client
```

For production testing without Docker:

```bash
npm run build
npm start
```
