// Mini dialog to rename, recolor or ungroup a Canvas frame.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, closeOverlay, theme } from "herdr";
import { FRAME_COLORS, withAlpha, getBoardById, boardFrames, updateFrame, deleteFrame } from "./store.js";

function findFrame(spaceId, frameId) {
  return boardFrames(getBoardById(spaceId)).find((f) => f.id === frameId) ?? null;
}

export function initFrameEditor(view, p, cx) {
  const frame = findFrame(p.spaceId, p.frameId);
  view.fr = {
    title: frame?.title ?? "",
    colorKey: frame?.colorKey ?? FRAME_COLORS[0].key,
    focused: true,
    done: false,
  };

  view.frameTitleInput = InputState.new({ placeholder: "Nome do grupo", value: view.fr.title });
  view.frameTitleInput.on("change", (_e, cx) => {
    view.fr.title = view.frameTitleInput.value();
    cx.notify();
  });
  view.frameTitleInput.on("submit", (_e, cx) => saveFrameEditor(view, p, cx));
  view.frameTitleInput.on("focus", (_e, cx) => {
    view.fr.focused = true;
    cx.notify();
  });
  view.frameTitleInput.on("blur", (_e, cx) => {
    view.fr.focused = false;
    cx.notify();
  });

  view.handle = cx.focus_handle();
  view.frameTitleInput.focus();
  cx.timer.after(140, () => view.frameTitleInput?.focus());
}

// Runs one write against the frame's space, then closes the dialog.
function finish(view, p, cx, write) {
  if (view.fr.done) return;
  view.fr.done = true;
  const space = spaces().find((s) => s.id === p.spaceId);
  if (!space) {
    closeOverlay(p.overlay);
    return;
  }
  cx.spawn(async () => {
    try {
      await write(space);
    } finally {
      closeOverlay(p.overlay);
    }
  });
}

export function saveFrameEditor(view, p, cx) {
  const title = view.frameTitleInput?.value() ?? view.fr.title;
  finish(view, p, cx, (space) => updateFrame(space, p.frameId, { title, colorKey: view.fr.colorKey }));
}

export function renderFrameEditor(view, p) {
  const t = theme();
  const fr = view.fr;
  const frame = findFrame(p.spaceId, p.frameId);
  if (!frame) return div();
  const color = t[fr.colorKey] ?? t.accent;
  const count = frame.cardIds?.length ?? 0;

  const btn = (id, label, style, onClick) => {
    const primary = style === "primary";
    const danger = style === "danger";
    return h_flex()
      .id(id)
      .h(30)
      .px(12)
      .items_center()
      .rounded(7)
      .border_1()
      .border_color(primary ? t.solid : danger ? withAlpha(t.ansi1, "66") : t.input)
      .bg(primary ? t.solid : danger ? withAlpha(t.ansi1, "1a") : t.raised)
      .text_color(primary ? t.solid_foreground : danger ? t.ansi1 : t.foreground)
      .text_size(12)
      .font_medium()
      .cursor_pointer()
      .hover((s) => s.opacity(0.88))
      .on_click(onClick)
      .child(label);
  };

  return v_flex()
    .id("canvas-frame-editor")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        cx.stop_propagation();
        closeOverlay(p.overlay);
      } else if (e.key === "enter" && (e.modifiers?.control || e.modifiers?.platform)) {
        cx.stop_propagation();
        saveFrameEditor(view, p, cx);
      }
    })
    .w_full()
    .h_full()
    .min_h(0)
    .p(18)
    .gap(12)
    .bg(t.popover)
    .text_color(t.foreground)
    .child(
      h_flex()
        .items_center()
        .gap(8)
        .child(div().flex_none().size(10).rounded(3).bg(color))
        .child(div().flex_1().text_size(13).font_semibold().child("Grupo"))
        .child(div().text_size(11).text_color(t.muted).child(`${count} ${count === 1 ? "card" : "cards"}`))
        .child(div().text_size(11).text_color(t.dim).child("Esc")),
    )
    .child(
      div()
        .id("fr-title-wrap")
        .h(36)
        .px(10)
        .flex()
        .items_center()
        .rounded(8)
        .border_1()
        .border_color(fr.focused ? t.accent : t.input)
        .bg(t.background)
        .cursor_text()
        .child(Input.new(view.frameTitleInput).w_full().text_size(12.3).text_color(t.foreground)),
    )
    .child(
      h_flex()
        .gap(8)
        .items_center()
        .children(
          FRAME_COLORS.map((option) => {
            const swatch = t[option.key] ?? t.accent;
            const active = fr.colorKey === option.key;
            return div()
              .id(`fr-color-${option.key}`)
              .size(26)
              .flex()
              .items_center()
              .justify_center()
              .rounded(13)
              .border_2()
              .border_color(active ? swatch : t.popover)
              .cursor_pointer()
              .tooltip(option.label)
              .on_click((_e, cx) => {
                fr.colorKey = option.key;
                cx.notify();
              })
              .child(div().size(16).rounded(8).bg(swatch));
          }),
        ),
    )
    .child(div().flex_1())
    .child(
      h_flex()
        .gap(8)
        .items_center()
        .child(
          btn("fr-ungroup", "Desagrupar", "danger", (_e, cx) =>
            finish(view, p, cx, (space) => deleteFrame(space, p.frameId)),
          ),
        )
        .child(div().flex_1())
        .child(btn("fr-cancel", "Cancelar", "normal", () => closeOverlay(p.overlay)))
        .child(btn("fr-save", "Salvar", "primary", (_e, cx) => saveFrameEditor(view, p, cx))),
    );
}
