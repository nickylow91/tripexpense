#!/usr/bin/env bash
set -euo pipefail

# Generate a private Android release signing keystore locally.
# NEVER commit the generated .jks file or passwords to a public repository.

OUT_PATH="${1:-tripexpense-release.jks}"
KEY_ALIAS="${ANDROID_KEY_ALIAS:-tripexpense}"

if [[ -f "$OUT_PATH" ]]; then
  echo "Error: $OUT_PATH already exists. Choose a different output path or remove it first." >&2
  exit 1
fi

if ! command -v keytool >/dev/null 2>&1; then
  echo "Error: keytool not found. Install JDK 17+ first." >&2
  exit 1
fi

if [[ -n "${ANDROID_KEYSTORE_PASSWORD:-}" ]]; then
  STORE_PASS="$ANDROID_KEYSTORE_PASSWORD"
else
  read -r -s -p "Enter keystore password (min 6 chars): " STORE_PASS
  echo ""
fi

if [[ -n "${ANDROID_KEY_PASSWORD:-}" ]]; then
  KEY_PASS="$ANDROID_KEY_PASSWORD"
else
  KEY_PASS="$STORE_PASS"
fi

DNAME="${ANDROID_KEY_DNAME:-CN=TripExpense, OU=Mobile, O=TripExpense, L=Local, ST=Local, C=MY}"

keytool -genkeypair -v \
  -keystore "$OUT_PATH" \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000 \
  -alias "$KEY_ALIAS" \
  -storepass "$STORE_PASS" \
  -keypass "$KEY_PASS" \
  -dname "$DNAME"

echo ""
echo "=== Certificate Fingerprint (SHA-256) ==="
keytool -list -v -keystore "$OUT_PATH" -alias "$KEY_ALIAS" -storepass "$STORE_PASS" | grep -E "SHA256:|Alias name:" || true

echo ""
echo "=== GitHub Actions Secrets Setup ==="
echo "Do NOT commit $OUT_PATH to git! Keep a safe offline backup."
echo "In GitHub -> Settings -> Secrets and variables -> Actions, add these 4 secrets:"
echo "  1. ANDROID_KEYSTORE_PASSWORD : (your keystore password)"
echo "  2. ANDROID_KEY_ALIAS         : $KEY_ALIAS"
echo "  3. ANDROID_KEY_PASSWORD      : (your key password)"
echo "  4. ANDROID_KEYSTORE_BASE64   : output of:"
echo "       base64 -w 0 \"$OUT_PATH\"   (Linux)"
echo "       base64 -i \"$OUT_PATH\" | tr -d '\\n'   (macOS)"
echo ""
