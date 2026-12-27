# TripExpense

A mobile-friendly, self-hosted group travel expense and shared pool tracker inspired by Tricount — packaged as a lightweight single-container Docker app built for **ARM64** (Raspberry Pi, Oracle ARM, Apple Silicon, NAS) and **AMD64** on default port **`4000`**.

## Features

- **Group Travel Expense Tracking**: Log what each expense was for, category, amount, exact **date & time**, notes, who paid (a member or the **Shared Pool**), and how it splits (**Equal**, **Exact amounts**, or **Weighted shares**).
- **Shared Money Pool**: Record cash deposits into and refunds from the trip's shared pool, monitor remaining pool balance in real time, and track each member's net contribution.
- **Receipt Photo Attachments**: Upload JPEG, PNG, GIF, or WebP photos from your phone's camera or gallery (automatically downscaled on-device for fast mobile uploads), preview full-screen in a lightbox, and download originals.
- **Member Roles & Access Levels**: Every member login is required to sign in. Assign per-trip **Write** (add/edit expenses, pool records, settlements, members) or **Read Only** (view ledger, balances, receipts, and export CSV) permissions. Also supports **Guest** participants who don't need a login account.
- **First-Run Web Setup**: No hardcoded passwords or required secret env vars — on first visit, the web app prompts you directly to set the administrator username and password.
- **Balances & Settlement Engine**: Deterministic integer-cent math with a minimal transfer plan covering both **Member → Member** settlements and **Shared Pool → Member** refunds (or top-ups if overdrawn).
- **CSV Export**: Download a spreadsheet-safe UTF-8 CSV ledger for any trip (available to both read-only and write members).
- **Zero Native Addons**: Built with Node.js 22's built-in `node:sqlite` and `node:crypto` (`scrypt` + opaque hashed sessions) for fast, reliable `linux/arm64` and `linux/amd64` Docker builds.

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
3. Once signed in, click **Users** in the top navigation to create accounts for friends/family with default **Write** or **Read Only** access.
4. Create a trip and add registered users (overriding their trip-level access to **Write** or **Read Only** as needed) or add **Guest** participants who don't need a login.

---

## Persistence & Backups

All application data lives inside the single `/data` volume:

- `/data/tripexpense.db` — SQLite database (users, sessions, trips, expenses, splits, pool history, settlements)
- `/data/uploads/` — Uploaded receipt photos

Back up the `tripexpense_data` Docker volume to preserve your complete expense history and receipts.

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Port the HTTP server listens on inside the container |
| `DATA_DIR` | `/data` | Directory holding `tripexpense.db` and `uploads/` |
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
