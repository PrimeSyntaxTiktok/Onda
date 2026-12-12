#!/usr/bin/env bash
# Rend un SVG en PNG transparent avec Edge headless. Usage : render-svg.sh in.svg out.png taille
set -e
EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
TMP="$(mktemp -d)"
cp "$1" "$TMP/in.svg"
SZ="${3:-512}"
printf '<html><body style="margin:0;background:transparent"><img src="in.svg" style="width:%spx;height:%spx;display:block"></body></html>' "$SZ" "$SZ" > "$TMP/page.html"
"$EDGE" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --default-background-color=00000000 --window-size=$SZ,$SZ --screenshot="$(cygpath -w "$TMP")\\out.png" "file:///$(cygpath -m "$TMP")/page.html" >/dev/null 2>&1 || true
cp "$TMP/out.png" "$2"
rm -rf "$TMP"
