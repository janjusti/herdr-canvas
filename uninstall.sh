#!/usr/bin/env bash
set -euo pipefail

HERDR_APP_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
BIN_DIR="${HERDR_CANVAS_BIN_DIR:-$HOME/.local/bin}"
AGENTS_SKILLS_DIR="${HERDR_CANVAS_SKILLS_DIR:-$HOME/.agents/skills}"

echo "==> Removing Herdr Canvas mod, CLI, and skill links (board data in data/canvas/ is preserved)"

TARGET_SKILL="$AGENTS_SKILLS_DIR/herdr-canvas"
DISCOVERY="$TARGET_SKILL/scripts/canvas_discovery.py"
if [[ ! -f "$DISCOVERY" && -f "${BASH_SOURCE[0]:-}" ]]; then
  DISCOVERY="$(dirname "${BASH_SOURCE[0]}")/skill/scripts/canvas_discovery.py"
fi
if [[ -f "$DISCOVERY" ]]; then
  python3 "$DISCOVERY" --unregister "$TARGET_SKILL/scripts/canvas_cli.py"
fi

rm -rf "$HERDR_APP_HOME/mods/canvas" "$HERDR_APP_HOME/mods/tabs-canvas" \
  "$HERDR_APP_HOME/mods/sheet-tabs-canvas" "$HERDR_APP_HOME/mods/pane-canvas"
rm -f "$HERDR_APP_HOME/layouts/main-canvas.json"
rm -f "$BIN_DIR/herdr-canvas"
rm -rf "$TARGET_SKILL"

for agent_root in "$HOME/.claude" "$HOME/.codex" "$HOME/.gemini"; do
  rm -f "$agent_root/skills/herdr-canvas"
done

if command -v herdr-app >/dev/null 2>&1; then
  herdr-app do layout.switch '{"name":"main"}' >/dev/null 2>&1 || true
fi

echo "  ✓ Uninstalled. Your saved boards/cards remain in $HERDR_APP_HOME/data/canvas/"
