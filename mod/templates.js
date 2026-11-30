// Popup that creates a ready-made mini-flow: connected cards, optionally closed by a loop.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, closeOverlay, theme, notify } from "herdr";
import { FLOW_TEMPLATES, createFlowTemplate, enqueuePanelAction, typeMeta, withAlpha } from "./store.js";

export function initTemplates(view, _p, cx) {
  view.templateAt = 0;
  view.creating = false;
  view.handle = cx.focus_handle();
  view.handle.focus();
}

export function runTemplateChoice(view, p, template, cx) {
  if (!template || view.creating) return;
  const space = spaces().find((s) => s.id === p.spaceId);
  if (!space) {
    closeOverlay(p.overlay);
    return;
  }
  view.creating = true;
  // The popup closes only afterwards, so its task is never torn down halfway.
  cx.spawn(async () => {
    try {
      const created = await createFlowTemplate(space, template.id, p.viewportWidth);
      if (!created) return;
      enqueuePanelAction({ kind: "focusCreatedCards", ids: created.cards.map((c) => c.id) });
      notify({
        title: `Fluxo criado: ${template.label}`,
        body: created.cards.map((c) => `#${c.code}`).join(" · "),
        level: "info",
        timeout: 2200,
      });
    } finally {
      closeOverlay(p.overlay);
    }
  });
}

// "FEAT → TASK ×2 → CHECK ↻": one badge per column and type.
function flowBadges(t, template) {
  const columns = [];
  for (const card of template.cards) {
    const types = (columns[card.col] ??= new Map());
    types.set(card.type, (types.get(card.type) ?? 0) + 1);
  }
  const separator = (text) => div().text_size(10).text_color(t.dim).child(text);
  const parts = [];
  columns.forEach((types, col) => {
    if (col > 0) parts.push(separator("→"));
    for (const [type, count] of types) {
      const meta = typeMeta(type);
      const color = t[meta.colorKey] ?? t.accent;
      parts.push(
        div()
          .px(5)
          .py(1)
          .rounded(4)
          .bg(withAlpha(color, "24"))
          .text_size(9.5)
          .font_semibold()
          .text_color(color)
          .child(count > 1 ? `${meta.short} ×${count}` : meta.short),
      );
    }
  });
  if (template.loop) parts.push(separator("↻"));
  return h_flex().gap(4).items_center().children(parts);
}

export function renderTemplates(view, p) {
  const t = theme();
  const count = FLOW_TEMPLATES.length;

  return v_flex()
    .id("canvas-templates")
    .track_focus(view.handle)
    .w_full()
    .min_h(0)
    .p(5)
    .bg(t.popover)
    .text_size(12.5)
    .on_key_down((e, cx) => {
      if (e.key === "down") view.templateAt = (view.templateAt + 1) % count;
      else if (e.key === "up") view.templateAt = (view.templateAt + count - 1) % count;
      else if (e.key === "enter") runTemplateChoice(view, p, FLOW_TEMPLATES[view.templateAt], cx);
      else if (e.key === "escape") closeOverlay(p.overlay);
      else return;
      cx.notify();
    })
    .child(
      div()
        .px(8)
        .py(5)
        .mb(4)
        .border_b(1)
        .border_color(t.border)
        .text_size(11)
        .font_semibold()
        .text_color(t.muted)
        .child("Criar mini-fluxo"),
    )
    .children(
      FLOW_TEMPLATES.map((template, i) =>
        v_flex()
          .id(`tpl-${template.id}`)
          .px(8)
          .py(5)
          .gap(3)
          .rounded(7)
          .cursor_pointer()
          .when(i === view.templateAt, (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => runTemplateChoice(view, p, template, cx))
          .child(div().text_size(12).text_color(t.foreground).child(template.label))
          .child(flowBadges(t, template)),
      ),
    );
}
