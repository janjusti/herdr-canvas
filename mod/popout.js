// Detached multi-monitor GPUI window lifecycle, bootstrap, active-space sync,
// and cross-window commands targeting the primary Herdr instance.
import * as fs from "fs/promises";
import { appHome, exec, home, notify, readTextFile, run, window as herdrWindow } from "herdr";

const POPOUT_LAYOUT_NAME = "canvas-window";
const POPOUT_DIR_SUFFIX = "-canvas-window";

const BOOTSTRAP_PY = `
import json, os, shutil, sys

primary_home, popout_home = sys.argv[1], sys.argv[2]
layout_name = sys.argv[3]

layouts_dir = os.path.join(popout_home, "layouts")
mods_src = os.path.join(primary_home, "mods", "canvas")
mods_dst = os.path.join(popout_home, "mods", "canvas")
os.makedirs(layouts_dir, exist_ok=True)
os.makedirs(mods_dst, exist_ok=True)

layout = {
    "id": "root",
    "type": "column",
    "children": [
        {
            "id": "canvas",
            "type": "block",
            "content": {
                "mod": "canvas",
                "props": {
                    "detached": True,
                    "primaryHome": primary_home,
                },
            },
        }
    ],
    "background": "canvas",
    "titlebar": "system",
}
with open(os.path.join(layouts_dir, f"{layout_name}.json"), "w", encoding="utf-8") as f:
    json.dump(layout, f, indent=2)
    f.write("\\n")

shared_path = os.path.join(popout_home, "shared.json")
shared = {}
if os.path.isfile(shared_path):
    try:
        with open(shared_path, "r", encoding="utf-8") as f:
            data = json.load(f)
            if isinstance(data, dict):
                shared = data
    except Exception:
        shared = {}
shared["layout"] = layout_name
shared["frame.welcomed"] = "skipped"
with open(shared_path, "w", encoding="utf-8") as f:
    json.dump(shared, f)

# Keep theme, fonts, and zoom synced with the primary Herdr window.
for rel in ("settings.json", "themes"):
    src = os.path.join(primary_home, rel)
    dst = os.path.join(popout_home, rel)
    if not os.path.exists(src):
        continue
    if os.path.islink(dst):
        if os.readlink(dst) != src:
            os.unlink(dst)
            os.symlink(src, dst)
    elif not os.path.exists(dst):
        os.symlink(src, dst)

# Suppress duplicate first-run/update toasts in the detached window.
for rel in ("seen.json", "update-notes.json"):
    src = os.path.join(primary_home, rel)
    dst = os.path.join(popout_home, rel)
    if os.path.isfile(src):
        shutil.copy2(src, dst)

# Mirror the primary window's active layout theme pick (light/dark) into the canvas layout state.
primary_shared_path = os.path.join(primary_home, "shared.json")
primary_layout = "main"
if os.path.isfile(primary_shared_path):
    try:
        with open(primary_shared_path, "r", encoding="utf-8") as f:
            ps = json.load(f)
            if isinstance(ps, dict) and isinstance(ps.get("layout"), str) and ps["layout"]:
                primary_layout = ps["layout"]
    except Exception:
        pass
primary_state_path = os.path.join(primary_home, "layouts", ".state", f"{primary_layout}.json")
if os.path.isfile(primary_state_path):
    try:
        with open(primary_state_path, "r", encoding="utf-8") as f:
            pst = json.load(f)
        theme_pick = pst.get("theme") if isinstance(pst, dict) else None
        if isinstance(theme_pick, dict):
            state_dir = os.path.join(layouts_dir, ".state")
            os.makedirs(state_dir, exist_ok=True)
            dst_state_path = os.path.join(state_dir, f"{layout_name}.json")
            dst_state = {}
            if os.path.isfile(dst_state_path):
                try:
                    with open(dst_state_path, "r", encoding="utf-8") as f:
                        existing = json.load(f)
                        if isinstance(existing, dict):
                            dst_state = existing
                except Exception:
                    dst_state = {}
            dst_state["theme"] = theme_pick
            with open(dst_state_path, "w", encoding="utf-8") as f:
                json.dump(dst_state, f, indent=2)
                f.write("\\n")
    except Exception:
        pass

# Sync the canvas mod into a real directory so hot-reload and asset lookup work reliably.
if os.path.isdir(mods_src):
    for name in os.listdir(mods_src):
        if not name.endswith((".js", ".py", ".svg", ".json")):
            continue
        src_file = os.path.join(mods_src, name)
        if os.path.isfile(src_file):
            shutil.copy2(src_file, os.path.join(mods_dst, name))
`;

const ATOMIC_FS_PY = `
import os, shutil, sys

op = sys.argv[1]
if op == "move":
    src, dst = sys.argv[2], sys.argv[3]
    parent = os.path.dirname(dst)
    if parent:
        os.makedirs(parent, exist_ok=True)
    tmp = f"{dst}.tmp.{os.getpid()}"
    try:
        shutil.copyfile(src, tmp)
        os.replace(tmp, dst)
    finally:
        for p in (src, tmp):
            try:
                if os.path.exists(p):
                    os.unlink(p)
            except OSError:
                pass
elif op == "mkdir":
    os.makedirs(sys.argv[2], exist_ok=True)
elif op == "unlink":
    try:
        os.unlink(sys.argv[2])
    except FileNotFoundError:
        pass
`;

export function popoutHomeFor(primaryHome) {
  const clean = String(primaryHome || `${home()}/.config/herdr-app`).replace(/\/+$/, "");
  if (clean.endsWith("/herdr-app")) {
    return `${clean.slice(0, -"/herdr-app".length)}/herdr-canvas-window`;
  }
  return `${clean}${POPOUT_DIR_SUFFIX}`;
}

export async function isPopoutRunning(popoutHome) {
  if (!popoutHome) return false;
  const res = await exec(
    "sh",
    ["-c", 'HERDR_APP_HOME="$1" herdr-app status >/dev/null 2>&1', "canvas-popout-status", popoutHome],
    { timeout: 2500 },
  ).catch(() => null);
  return Boolean(res && res.code === 0);
}

export async function ensurePopoutWorkspace(primaryHome, popoutHome = popoutHomeFor(primaryHome)) {
  const res = await exec("python3", ["-c", BOOTSTRAP_PY, primaryHome, popoutHome, POPOUT_LAYOUT_NAME], {
    timeout: 8000,
  });
  if (res.code !== 0) {
    throw new Error(res.stderr?.trim() || "Falha ao preparar workspace da janela flutuante.");
  }
  return popoutHome;
}

export async function launchPopoutWindow(primaryHome, options = {}) {
  const popoutHome = await ensurePopoutWorkspace(primaryHome);
  const alreadyOpen = await isPopoutRunning(popoutHome);
  if (alreadyOpen) {
    // Best-effort focus on Hyprland; safe no-op elsewhere.
    await exec(
      "sh",
      [
        "-c",
        'if command -v hyprctl >/dev/null 2>&1; then hyprctl dispatch focuswindow "title:^Herdr Canvas" >/dev/null 2>&1 || true; fi',
      ],
      { timeout: 2000 },
    ).catch(() => {});
    notify({
      title: "Canvas já está desacoplado",
      body: "Janela flutuante ativa",
      level: "info",
      timeout: 2000,
    });
    return { ok: true, alreadyOpen: true, popoutHome };
  }

  const platform = herdrWindow?.()?.platform;
  const cmd =
    platform === "macos"
      ? 'HERDR_APP_HOME="$1" nohup herdr-app >/dev/null 2>&1 </dev/null &'
      : 'if command -v setsid >/dev/null 2>&1; then HERDR_APP_HOME="$1" setsid -f herdr-app >/dev/null 2>&1 </dev/null; else HERDR_APP_HOME="$1" nohup herdr-app >/dev/null 2>&1 </dev/null & fi';

  const res = await exec("sh", ["-c", cmd, "canvas-popout-launch", popoutHome], { timeout: 5000 });
  if (res.code !== 0) {
    notify({
      title: "Não foi possível abrir janela do Canvas",
      body: res.stderr?.trim() || "Verifique se `herdr-app` está no PATH",
      level: "warning",
      timeout: 3000,
    });
    return { ok: false, alreadyOpen: false, popoutHome };
  }

  if (options.hideDockedPanel !== false) {
    run("layout.hide", { id: "panel" });
  }
  notify({
    title: "Canvas desacoplado",
    body: "Janela GPUI independente aberta — conectada ao space ativo",
    level: "info",
    timeout: 2400,
  });
  return { ok: true, alreadyOpen: false, popoutHome };
}

export async function runInMainWindow(primaryHome, command, args = null) {
  if (!primaryHome || !command) return { code: 1, stdout: "", stderr: "missing args" };
  const script = args
    ? 'HERDR_APP_HOME="$1" herdr-app do "$2" "$3"'
    : 'HERDR_APP_HOME="$1" herdr-app do "$2"';
  const argv = args
    ? ["-c", script, "canvas-main-do", primaryHome, command, JSON.stringify(args)]
    : ["-c", script, "canvas-main-do", primaryHome, command];
  return exec("sh", argv, { timeout: 4000 }).catch(() => ({ code: 1, stdout: "", stderr: "" }));
}

export async function redockToMainWindow(primaryHome) {
  if (primaryHome) {
    await runInMainWindow(primaryHome, "layout.show", { id: "panel" });
    await runInMainWindow(primaryHome, "layout.select", { stack: "panel-body", child: "canvas" });
  }
  run("window.close");
}

export async function readMainWindowActiveSpace(primaryHome) {
  if (!primaryHome) return null;
  const raw = await readTextFile(`${primaryHome}/view.json`).catch(() => null);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    const spaceId = typeof parsed?.active === "string" ? parsed.active : null;
    if (!spaceId) return null;
    const tabId = typeof parsed?.spaces?.[spaceId] === "string" ? parsed.spaces[spaceId] : null;
    const focusedPane =
      tabId && typeof parsed?.tabs?.[tabId]?.focused === "string"
        ? parsed.tabs[tabId].focused
        : null;
    return { spaceId, tabId, focusedPane };
  } catch {
    return null;
  }
}

export async function readMainWindowStatus(primaryHome) {
  if (!primaryHome) return null;
  const res = await exec(
    "sh",
    ["-c", 'HERDR_APP_HOME="$1" herdr-app status', "canvas-main-status", primaryHome],
    { timeout: 3000 },
  ).catch(() => null);
  if (!res || res.code !== 0) return null;
  try {
    return JSON.parse(res.stdout || "null");
  } catch {
    return null;
  }
}

export function pasteTextToMainWindowTerminal(primaryHome, text, title, body, cx) {
  cx.spawn(async (cx) => {
    cx.write_to_clipboard(text);
    const status = await readMainWindowStatus(primaryHome);
    const targetPane = status?.focused_pane || null;
    if (targetPane) {
      await runInMainWindow(primaryHome, "pane.focus", { pane: targetPane });
      await cx.sleep(40);
    }
    const pasted = await runInMainWindow(primaryHome, "terminal.paste");
    if (pasted.code === 0) {
      notify({
        title,
        body: `${body} → janela principal`,
        level: "info",
        timeout: 2400,
      });
    } else {
      notify({
        title: `${title} (copiada)`,
        body: "Referência copiada para a área de transferência",
        level: "info",
        timeout: 2400,
      });
    }
  });
}

export function focusAgentInMainWindow(primaryHome, address, hasPane) {
  if (!primaryHome || !address) return;
  const cmd = hasPane ? "pane.focus" : "terminal.peek";
  runInMainWindow(primaryHome, cmd, { terminal: address }).catch(() => {});
}

let stagingSeq = 0;

// Atomic cross-home filesystem helpers for the detached window (whose fs/promises
// write root is ~/.config/herdr-canvas-window rather than ~/.config/herdr-app).
export async function writeExternalTextAtomic(filePath, content) {
  const stageDir = `${appHome()}/.canvas-staging`;
  await fs.mkdir(stageDir, { recursive: true });
  const stagePath = `${stageDir}/w-${Date.now()}-${++stagingSeq}.tmp`;
  await fs.writeFile(stagePath, String(content ?? ""), "utf8");
  const res = await exec("python3", ["-c", ATOMIC_FS_PY, "move", stagePath, filePath], { timeout: 5000 });
  if (res.code !== 0) {
    await fs.unlink(stagePath).catch(() => {});
    throw new Error(res.stderr?.trim() || `Falha ao salvar ${filePath}`);
  }
}

export async function mkdirExternal(dirPath) {
  const res = await exec("python3", ["-c", ATOMIC_FS_PY, "mkdir", dirPath], { timeout: 5000 });
  if (res.code !== 0) {
    throw new Error(res.stderr?.trim() || `Falha ao criar pasta ${dirPath}`);
  }
}

export async function unlinkExternal(filePath) {
  await exec("python3", ["-c", ATOMIC_FS_PY, "unlink", filePath], { timeout: 5000 }).catch(() => {});
}
