#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

CONF_PATH="$ROOT_DIR/src-tauri/tauri.conf.json"
CERT_NAME="JarvisHub Local Dev"
KEYCHAIN_PATH="${HOME}/Library/Keychains/login.keychain-db"

if [[ ! -f "$CONF_PATH" ]]; then
  echo "[build:mac] Не найден конфиг $CONF_PATH" >&2
  exit 1
fi

PRODUCT_NAME="$(node -e "const c=require('./src-tauri/tauri.conf.json'); console.log(c.productName || 'JarvisHub');")"
BUNDLE_ID="$(node -e "const c=require('./src-tauri/tauri.conf.json'); console.log(c.identifier || 'com.jarvishub.app');")"
if [[ -z "$BUNDLE_ID" && -d "/Applications/${PRODUCT_NAME}.app" ]]; then
  BUNDLE_ID="$(osascript -e "id of app \"${PRODUCT_NAME}\"" 2>/dev/null || echo 'com.jarvishub.app')"
fi

APP_NAME="${PRODUCT_NAME}.app"
BUILT_APP="$ROOT_DIR/src-tauri/target/release/bundle/macos/${APP_NAME}"
DEST_APP="/Applications/${APP_NAME}"

echo "[build:mac] Продукт: $PRODUCT_NAME ($BUNDLE_ID)"

# 1. Stop running JarvisHub processes (binary name may be lowercase on macOS)
echo "[build:mac] Остановка запущенного ${PRODUCT_NAME}..."
pkill -9 -x JarvisHub >/dev/null 2>&1 || true
pkill -9 -x jarvishub >/dev/null 2>&1 || true
pkill -9 -f "${DEST_APP}/Contents/MacOS/" >/dev/null 2>&1 || true
sleep 1

# 2. Reset stale macOS TCC ScreenCapture cache before re-signing/re-installing
echo "[build:mac] Сброс кэша ScreenCapture в macOS TCC для ${BUNDLE_ID}..."
tccutil reset ScreenCapture "$BUNDLE_ID" >/dev/null 2>&1 || true

# 3. Ensure a stable local Code Signing certificate exists in user login Keychain
ensure_signing_identity() {
  if security find-identity -v -p codesigning "$KEYCHAIN_PATH" 2>/dev/null | grep -qF "$CERT_NAME"; then
    echo "$CERT_NAME"
    return 0
  fi

  local OPENSSL_BIN="/usr/bin/openssl"
  if [[ ! -x "$OPENSSL_BIN" ]]; then
    OPENSSL_BIN="$(command -v openssl || true)"
  fi
  if [[ -z "$OPENSSL_BIN" ]]; then
    return 1
  fi

  local TMP_DIR
  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' RETURN

  cat > "$TMP_DIR/cert.cnf" <<EOF
[ req ]
default_bits       = 2048
distinguished_name = req_distinguished_name
x509_extensions    = v3_codesign
prompt             = no

[ req_distinguished_name ]
CN = ${CERT_NAME}
O  = JarvisHub Local

[ v3_codesign ]
basicConstraints = critical,CA:FALSE
keyUsage         = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
subjectKeyIdentifier = hash
EOF

  "$OPENSSL_BIN" req -x509 -newkey rsa:2048 -nodes \
    -keyout "$TMP_DIR/key.pem" \
    -out "$TMP_DIR/cert.pem" \
    -days 3650 \
    -config "$TMP_DIR/cert.cnf" >/dev/null 2>&1

  local P12_PASS="jarvishub-local-sign"
  "$OPENSSL_BIN" pkcs12 -export \
    -out "$TMP_DIR/cert.p12" \
    -inkey "$TMP_DIR/key.pem" \
    -in "$TMP_DIR/cert.pem" \
    -passout "pass:${P12_PASS}" >/dev/null 2>&1

  security import "$TMP_DIR/cert.p12" \
    -k "$KEYCHAIN_PATH" \
    -P "$P12_PASS" \
    -T /usr/bin/codesign >/dev/null 2>&1 || true

  # Trust cert for code signing in the user login keychain (no system admin prompt)
  security add-trusted-cert -r trustRoot -p codeSign -k "$KEYCHAIN_PATH" "$TMP_DIR/cert.pem" >/dev/null 2>&1 || true

  if security find-identity -v -p codesigning "$KEYCHAIN_PATH" 2>/dev/null | grep -qF "$CERT_NAME"; then
    echo "$CERT_NAME"
    return 0
  fi
  return 1
}

SIGN_IDENTITY=""
if SIGN_IDENTITY="$(ensure_signing_identity)"; then
  echo "[build:mac] Используется сертификат подписи: $SIGN_IDENTITY"
else
  # Fallback to any valid signing identity in keychain, or ad-hoc if none
  FIRST_VALID="$(security find-identity -v -p codesigning 2>/dev/null | awk -F'"' '/"/{print $2; exit}' || true)"
  if [[ -n "$FIRST_VALID" ]]; then
    SIGN_IDENTITY="$FIRST_VALID"
    echo "[build:mac] Используется найденный сертификат: $SIGN_IDENTITY"
  else
    SIGN_IDENTITY="-"
    echo "[build:mac] ВНИМАНИЕ: используется ad-hoc подпись (-). При проблемах с TCC разрешите JarvisHub в Keychain."
  fi
fi

# 4. Build Chrome/Opera extension + Tauri macOS release bundle
echo "[build:mac] Сборка расширения браузера и релизного бандла JarvisHub..."
npm run build:extension

if [[ -d "/Library/Developer/CommandLineTools" ]]; then
  export DEVELOPER_DIR="/Library/Developer/CommandLineTools"
fi
npm run tauri build -- --bundles app

if [[ ! -d "$BUILT_APP" ]]; then
  echo "[build:mac] Ошибка: собранный бандл не найден по пути $BUILT_APP" >&2
  exit 1
fi

# 5. Install to /Applications, sign consistently, strip quarantine, and verify
echo "[build:mac] Установка в $DEST_APP..."
rm -rf "$DEST_APP"
cp -R "$BUILT_APP" "$DEST_APP"
xattr -cr "$DEST_APP"

echo "[build:mac] Подпись бандла (${SIGN_IDENTITY})..."
codesign --force --deep --sign "$SIGN_IDENTITY" "$DEST_APP"
xattr -cr "$DEST_APP"

echo "[build:mac] Проверка подписи (codesign -dvv):"
codesign -dvv "$DEST_APP" 2>&1 | head -n 16

echo "[build:mac] Запуск $DEST_APP..."
open -a "$DEST_APP"
sleep 2
pgrep -fl "jarvishub|JarvisHub" || true
echo "[build:mac] Готово!"
