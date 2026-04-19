#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DESKTOP_DIR="${ROOT_DIR}/desktop"
OUT_DIR="${ROOT_DIR}/packaging/deb/out"

if ! command -v npm >/dev/null 2>&1; then
  echo "ERROR: necesitas npm instalado para construir el .deb autocontenido." >&2
  exit 1
fi

mkdir -p "${OUT_DIR}"

echo "==> Instalando dependencias (Electron + electron-builder)"
(
  cd "${DESKTOP_DIR}"
  npm install --no-audit --no-fund --silent
)

echo "==> Construyendo .deb autocontenido con electron-builder"
(
  cd "${DESKTOP_DIR}"
  npx electron-builder --linux deb --x64 --publish=never
)

echo
echo "Paquetes generados en:"
ls -1 "${OUT_DIR}"/*.deb 2>/dev/null || echo "  (sin salida)"
echo
echo "Para instalar:"
ls -1 "${OUT_DIR}"/*.deb 2>/dev/null | head -1 | xargs -I{} echo "  sudo apt install {}"
