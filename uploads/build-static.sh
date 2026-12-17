#!/usr/bin/env bash
# Gera a exportação estática (out/) para o Capacitor.
# A rota /api/health (usada só pela plataforma de preview) depende de servidor e é movida temporariamente.
set -euo pipefail
cd "$(dirname "$0")/.."
mv src/app/api /tmp/btc-acumula-api-backup
trap 'mv /tmp/btc-acumula-api-backup src/app/api' EXIT
NEXT_OUTPUT=export npx next build
