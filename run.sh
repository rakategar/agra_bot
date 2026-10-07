#!/usr/bin/env bash
# Bot butuh Node 22+ (modul node:sqlite). Node sistem masih v20,
# jadi pakai Node 22 lokal di ~/.local/node22 tanpa mengubah node sistem.
export PATH="$HOME/.local/node22/bin:$PATH"
cd "$(dirname "$0")"
exec npm run dev
