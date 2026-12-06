"""Clone the active Herdr layout and add the Canvas panel."""

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

app_home = Path(sys.argv[1])
layouts_dir = app_home / "layouts"
mods_dir = app_home / "mods"
shared_path = app_home / "shared.json"

if not layouts_dir.is_dir():
    print("  ! Herdr layouts directory not found yet — open Herdr once and re-run install.sh.")
    raise SystemExit(0)

active_layout = "main"
if shared_path.is_file():
    try:
        sh = json.loads(shared_path.read_text(encoding="utf-8"))
        if isinstance(sh.get("layout"), str) and (layouts_dir / f"{sh['layout']}.json").is_file():
            active_layout = sh["layout"]
    except Exception:
        pass

layout_file = layouts_dir / f"{active_layout}.json"
if not layout_file.is_file():
    layout_file = layouts_dir / "main.json"
    active_layout = "main"

if not layout_file.is_file():
    print("  ! No base layout found in ~/.config/herdr-app/layouts; skipping layout wiring.")
    raise SystemExit(0)

def layout_nodes(node):
    if isinstance(node, dict):
        yield node
        for child in node.get("children") or []:
            yield from layout_nodes(child)


def clone_tabs(name):
    base = mods_dir / name
    entry = base / "main.js"
    if not entry.is_file():
        return None

    clone = mods_dir / f"{name}-canvas"
    source = entry.read_text(encoding="utf-8").replace(f"mods/{name}/", f"mods/{clone.name}/")
    if 'panelButton("canvas"' not in source:
        source, enabled = re.subn(
            r'const enabled = shared\("workspace\.panels"\) \?\? \["files", "changes"\];',
            'const enabled = [...new Set([...(shared("workspace.panels") ?? ["files", "changes"]), "canvas"])];',
            source,
            count=1,
        )
        source, button = re.subn(
            r'^([ \t]*)\.when\(((?:panelIcons && )?)enabled\.includes\("changes"\),[^\n]+\)$',
            r'\g<0>\n\1.when(\2enabled.includes("canvas"), el => el.child(panelButton("canvas", "Canvas", "mods/canvas/canvas.svg")))',
            source,
            count=1,
            flags=re.MULTILINE,
        )
        if not enabled or not button:
            print(f"  ! Could not add the Canvas button to '{name}'; left the tab bar untouched.")
            return None
        if name == "sheet-tabs":
            source = source.replace(
                '(enabled.includes("changes") ? 86 : 0);',
                '(enabled.includes("changes") ? 86 : 0) + (enabled.includes("canvas") ? 80 : 0);',
                1,
            ).replace(
                'panel === "files" || panel === "changes"',
                'panel === "files" || panel === "changes" || panel === "canvas"',
                1,
            )

    shutil.copytree(base, clone, dirs_exist_ok=True)
    (clone / "main.js").write_text(source, encoding="utf-8")
    print(f"  ✓ Created cloned tabs mod -> mods/{clone.name}")
    return clone.name

layout_data = json.loads(layout_file.read_text(encoding="utf-8"))
mod_names = {
    content.get("mod")
    for node in layout_nodes(layout_data)
    if isinstance(content := node.get("content"), dict)
}
known_tabs = {"tabs", "sheet-tabs"}
generated = active_layout.endswith("-canvas") and (
    layouts_dir / f"{active_layout.removesuffix('-canvas')}.json"
).is_file()
if "canvas" in mod_names and not (generated and mod_names & known_tabs):
    print(f"  ✓ Active layout '{active_layout}' already includes the Canvas panel (left untouched).")
    raise SystemExit(0)

# 1. Clone the tab bar used by the active layout and add the Canvas button.
tab_clones = {}
for name in sorted(known_tabs & mod_names):
    clone = clone_tabs(name)
    if clone is not None:
        tab_clones[name] = clone

# 2. Clone shipped `pane` -> `pane-canvas` with Canvas right-drag drop highlight.
base_pane = mods_dir / "pane"
pane_canvas = mods_dir / "pane-canvas"
if base_pane.is_dir():
    shutil.copytree(base_pane, pane_canvas, dirs_exist_ok=True)
    pane_js_path = pane_canvas / "main.js"
    if pane_js_path.is_file():
        js = pane_js_path.read_text(encoding="utf-8")
        js = js.replace("mods/pane/", "mods/pane-canvas/")
        if "herdr.canvas.drag.v1" not in js:
            js = js.replace(
                'import { panes, props, run, theme, home, layout } from "herdr";',
                'import { panes, props, run, theme, home, layout } from "herdr";\n\nconst DRAG_SYM = Symbol.for("herdr.canvas.drag.v1");',
                1,
            )
            js = js.replace(
                "init() { this.hovered = false; }",
                "init() { this.hovered = false; this.dropTarget = false; this.dropCode = null; }",
                1,
            )
            js = js.replace(
                '.bg(t.background)',
                '.bg(globalThis[DRAG_SYM]?.active && globalThis[DRAG_SYM]?.targetPane === pane ? t.selected : t.background)',
                1,
            )
            js = js.replace(
                '.border_color(t.border)',
                '.border_color(globalThis[DRAG_SYM]?.active && globalThis[DRAG_SYM]?.targetPane === pane ? t.accent : t.border)',
                1,
            )
            hook = """      .on_window_mouse_move((e, cx) => {
        const d = globalThis[DRAG_SYM];
        if (!d?.pending && !d?.active) {
          if (this.dropTarget) { this.dropTarget = false; this.dropCode = null; cx.notify(); }
          return;
        }
        const cur = this.me();
        if (cur?.terminal && e.bounds) {
          const lbl = cur.name || ((cur.program?.agent || cur.program?.shell) && cur.program.name) || cur.title || cur.terminal;
          d.paneBounds.set(cur.pane, { x: e.bounds.x, y: e.bounds.y, width: e.bounds.width, height: e.bounds.height, pane: cur.pane, terminal: cur.terminal, tab: cur.tab, label: lbl });
        }
        if (!d.active) return;
        const matched = Boolean(cur && d.targetPane === cur.pane);
        const tag = d.kind === "skill" ? "skill" : d.code;
        if (matched !== this.dropTarget || (matched && this.dropCode !== tag)) {
          this.dropTarget = matched; this.dropCode = tag; cx.notify();
        }
      })
      .on_window_mouse_up("right", (_e, cx) => { if (this.dropTarget) { this.dropTarget = false; this.dropCode = null; cx.notify(); } })
      .on_window_mouse_up("left", (_e, cx) => { if (this.dropTarget) { this.dropTarget = false; this.dropCode = null; cx.notify(); } })
      .on_click(() => run("pane.focus", { pane }))"""
            js = js.replace('      .on_click(() => run("pane.focus", { pane }))', hook, 1)
        pane_js_path.write_text(js, encoding="utf-8")
    print("  ✓ Created cloned pane mod -> mods/pane-canvas")

# 3. Create cloned layout `main-canvas.json` (or `<active>-canvas.json`).
target_layout_name = f"{active_layout}-canvas" if not active_layout.endswith("-canvas") else active_layout
target_layout_file = layouts_dir / f"{target_layout_name}.json"

def patch_layout(node) -> None:
    if not isinstance(node, dict):
        return
    if node.get("id") == "panel-body" and isinstance(node.get("children"), list):
        if not any(ch.get("id") == "canvas" for ch in node["children"] if isinstance(ch, dict)):
            node["children"].append({"id": "canvas", "type": "block", "content": {"mod": "canvas"}})
    content = node.get("content")
    if isinstance(content, dict):
        if content.get("mod") in tab_clones:
            content["mod"] = tab_clones[content["mod"]]
        pane_cfg = content.get("pane")
        if isinstance(pane_cfg, dict):
            hdr = pane_cfg.get("header")
            if isinstance(hdr, dict) and isinstance(hdr.get("content"), dict):
                if hdr["content"].get("mod") == "pane" and pane_canvas.is_dir():
                    hdr["content"]["mod"] = "pane-canvas"
    for child in node.get("children") or []:
        patch_layout(child)

patch_layout(layout_data)
target_layout_file.write_text(json.dumps(layout_data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
print(f"  ✓ Created layout -> layouts/{target_layout_name}.json")

# 4. Activate the new layout or save it as the next launch's default.
activated = False
if shutil.which("herdr-app") and (app_home / "herdr-app.sock").exists():
    env = {**os.environ, "HERDR_APP_HOME": str(app_home)}
    res = subprocess.run(
        ["herdr-app", "do", "layout.switch", json.dumps({"name": target_layout_name})],
        capture_output=True,
        text=True,
        env=env,
        check=False,
    )
    if res.returncode == 0:
        activated = True
        print(f"  ✓ Switched running Herdr to layout '{target_layout_name}'")

if not activated:
    try:
        sh = json.loads(shared_path.read_text(encoding="utf-8")) if shared_path.is_file() else {}
        if not isinstance(sh, dict):
            sh = {}
        sh["layout"] = target_layout_name
        shared_path.write_text(json.dumps(sh, ensure_ascii=False), encoding="utf-8")
        print(f"  ✓ Set default layout to '{target_layout_name}' in shared.json")
    except Exception:
        print(f"  ! Select layout '{target_layout_name}' in Herdr's command palette (Ctrl+Shift+P).")
