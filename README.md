# TripExpense

A mobile-friendly, self-hosted group travel expense and shared pool tracker inspired by Tricount — packaged as a lightweight single-container Docker app built for **ARM64** (Raspberry Pi, Oracle ARM, Apple Silicon, NAS) and **AMD64** on default port **`4000`**, plus a companion **Android app** built via GitHub Actions.

## Features

- **Group Travel Expense Tracking**: Log what each expense was for, choose from **12 visual receipt category icons** (Food, Drinks, Transport, Flight, Stay, Activities, Tickets, Groceries, Shopping, Fuel, Health, Other), record amount, exact **date & time**, notes, payer (member or **Shared Pool**), and **Equal / Exact / Shares** splits with integer-cent math.
- **Unified Timeline (Expenses + Pool Deposits)**: The **Expenses** tab displays both spending and pool deposit/refund transactions chronologically in one feed with **All / Expenses / Deposits** filter pills (deposits never inflate `Total Spending`).
- **Per-Expense Currencies & Fixed Exchange Rates**: Record expenses in any currency while automatically converting totals and splits into the trip's main currency. Define agreed fixed exchange rates per trip (`1 JPY = 0.0300 MYR`, etc.) and optionally recalculate existing expenses when updating a rate.
- **Shared Money Pool & Member Contribution Breakdown**: Record cash deposits into and refunds from the shared pool. In **Balances**, tap any member row to inspect their complete deposit/refund list with exact dates, notes, proof photos, and direct expenses paid.
- **Key Payer (Main Collector) Settlement Mode**: Optionally select a **Key Payer** per trip (in **Balances** or **Trip Settings**). New expenses default `Paid by` to them, and everyone who owes pays back directly to the Key Payer instead of cross-member transfer chains.
- **Instant Camera & Gallery Receipt Uploads**: Tap **Take Photo** (`capture="environment"`) for instant mobile camera capture or **Gallery / File** to pick an existing photo, with live thumbnail preview, client-side downscaling, magic-byte validation, `/data/uploads/` persistence, and full-screen lightbox viewing.
- **App-Like Navigation & PWA**: Proper URL + History API routing and modal back-stack handling mean pressing hardware/swipe/browser **Back** closes open dialogs, steps through tabs, and returns to the previous screen inside the app instead of exiting. Installable as a standalone web app on **iOS** and **Android** via *Add to Home Screen* (`manifest.webmanifest` + app icons).
- **Shareable Invite Links & Phone Quick Share**: No SMTP server required. Creating a user (including replacing a guest member in-place to preserve all expenses and balances) or tapping the **Share** icon generates a one-time 7-day invite link (`/?invite=<token>`), automatically copies it to your clipboard, and opens your phone's **Quick Share** sheet (with one-tap **WhatsApp** and **Telegram** links as fallback).
- **First-Run Web Setup & Access Levels**: Every route and receipt requires login. On first launch, the web app prompts you directly to set the administrator password. Assign per-trip **Write** or **Read Only** permissions (plus optional unlinked **Guest** participants).
- **CSV Export**: Download a spreadsheet-safe UTF-8 CSV ledger including original currency, original amount, exchange rate, and converted trip currency amount.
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

> **Note for GHCR:** If your package on GitHub is set to private, either make `ghcr.io/nickylow91/tripexpense` public in GitHub Packages settings or add a GitHub Registry credential in Portainer.

### Option B: Portainer Git Repository Stack (Build Locally on Your ARM64 Host)

1. In **Portainer**, go to **Stacks → Add stack**.
2. Select **Repository**.
3. Repository URL: `https://github.com/nickylow91/tripexpense`
4. Reference: `refs/heads/main`
5. Compose path: `docker-compose.yml`
6. Click **Deploy the stack**. Portainer builds the image natively for your ARM64 host using zero native C++ addons.

---

## Android App (GitHub Actions Build & Release Signing)

The `android/` folder contains a native Kotlin Android app that connects to your self-hosted TripExpense server URL with:
- Hardware/gesture **Back** navigation synced directly to in-app views, tabs, and modals
- Native **Camera & Gallery** receipt picker (`FileProvider`)
- Native Android **Quick Share** sheet for invite links (works even over plain HTTP LAN!)
- Encrypted on-device **Cloudflare Zero Trust Access Service Token** settings (`CF-Access-Client-Id` and `CF-Access-Client-Secret`, stored in Android `EncryptedSharedPreferences` and sent only to your configured server origin)

*(On iPhone/iPad, open your server URL in Safari and tap **Share → Add to Home Screen** for a standalone app-like experience.)*

### 1. Generate Your Private Signing Keystore (Never Commit It!)

Because this repository is public, **never commit `.jks`/`.keystore` files or passwords to Git**. Run the helper script locally:

```bash
./android/scripts/generate-keystore.sh ~/tripexpense-release.jks
```

Keep a safe offline backup of `~/tripexpense-release.jks` and note its passwords and alias.

### 2. Configure GitHub Actions Secrets

In your GitHub repository go to **Settings → Secrets and variables → Actions** and add these 4 repository secrets:

| Secret | Value |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Base64 string of your `.jks` file (`base64 -w 0 ~/tripexpense-release.jks` on Linux, `base64 -i ~/tripexpense-release.jks \| tr -d '\n'` on macOS) |
| `ANDROID_KEYSTORE_PASSWORD` | Your keystore password |
| `ANDROID_KEY_ALIAS` | Key alias (default: `tripexpense`) |
| `ANDROID_KEY_PASSWORD` | Your key password |

### 3. Build & Download APKs

The `.github/workflows/android.yml` workflow automatically runs unit tests (`./gradlew testDebugUnitTest`), builds the debug APK, and builds the release APK (signed automatically once the 4 secrets above are configured; otherwise unsigned).
- Push changes under `android/`, trigger **Actions → Android Build & Test → Run workflow**, or push a version tag (`git tag v1.0.0 && git push --tags`) to attach APKs directly to a GitHub Release.

### 4. Cloudflare Zero Trust Access Service Token (Optional)

If your self-hosted TripExpense server sits behind **Cloudflare Zero Trust Access**, create a **Service Token** in Cloudflare Zero Trust (**Access → Service Auth → Service Tokens**), allow it in a **Service Auth** policy for your TripExpense hostname, and enter the **Client ID** and **Client Secret** in the Android app's **Server & Connection Settings** screen (tap the gear icon in the top bar anytime). Use **Test Connection** to verify `/api/health` responds with HTTP 200.

---

## First-Run Admin Setup & Access Levels

1. Visit `http://<host>:4000` after starting the container.
2. You are greeted with the **Set up administrator account** screen. Enter your username (default `admin`), display name, and password (min 8 characters).
3. Once signed in, click **Admin** in the top navigation to create member accounts (optionally replacing existing trip guest members in-place) with default **Write** or **Read Only** access.
4. Generate one-time invite links to share via WhatsApp, Telegram, or your phone's Quick Share menu — recipients open the link and set their own password.

---

## Persistence & Backups

All application data lives inside the single `/data` volume:

- `/data/tripexpense.db` — SQLite database (users, sessions, trips, key payer setting, fixed exchange rates, expenses, splits, pool history, settlements, invitations)
- `/data/uploads/` — Uploaded receipt photos

Back up the `tripexpense_data` Docker volume to preserve your complete expense history and receipts.

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4000` | Port the HTTP server listens on inside the container |
| `DATA_DIR` | `/data` | Directory holding `tripexpense.db` and `uploads/` |
| `APP_BASE_URL` | auto-detected | Optional public URL prefix used inside generated invite links (e.g., `https://trips.example.com`) |
| `COOKIE_SECURE` | `auto` | `auto` uses `Secure` cookies only over HTTPS (works on plain HTTP LAN `http://<ip>:4000` AND HTTPS reverse proxies). Set `true` or `false` to override |
| `SESSION_TTL_DAYS` | `30` | Login session duration in days |
| `TZ` | system | Container timezone (e.g., `Asia/Kuala_Lumpur`) |

---

## Local Development

Requires **Node.js >= 22.5**.

```bash
# Install dependencies
npm run install:all

# Run backend tests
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
