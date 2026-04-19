#!/bin/bash
# Arranque con Electron del sistema (optdepend).
set -euo pipefail
exec electron /usr/share/estudio-biblico-desktop "$@"
