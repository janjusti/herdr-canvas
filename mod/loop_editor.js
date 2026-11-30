// Modal dialog for configuring or operating a Canvas Loop edge (back-edge).
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { spaces, closeOverlay, theme, notify } from "herdr";
import {
  DEFAULT_LOOP_MAX,
  withAlpha,
  getBoardById,
  boardEdges,
  computeLoopNodes,
  updateLoopEdge,
  retryLoop,
  passLoop,
  disconnectEdge,
} from "./store.js";

export function initLoopEditor(view, p, cx) {
  const board = getBoardById(p.spaceId);
  const edge = board ? boardEdges(board).find((e) => e.id === p.edgeId) : null;
  view.lp = {
    spaceId: p.spaceId,
    edgeId: p.edgeId,
    until: edge?.until ?? "",
    maxIterations: Math.max(1, Number(edge?.maxIterations) || DEFAULT_LOOP_MAX),
    iteration: Math.max(1, Number(edge?.iteration) || 1),
    reason: "",
    focusField: "until",
  };

  view.titleInput = InputState.new({
    placeholder: "Ex.: Testes E2E, lint e validação visual passando sem regressões",
    value: view.lp.until,
  });
  view.bodyInput = InputState.new({
    placeholder: "Motivo opcional para registrar ao disparar nova iteração...",
    value: "",
  });

  view.titleInput.on("change", (_e, cx) => {
    view.lp.until = view.titleInput.value();
    cx.notify();
  });
  view.titleInput.on("submit", (_e, cx) => saveLoopEditor(view, p, cx));
  view.titleInput.on("focus", (_e, cx) => {
    view.lp.focusField = "until";
    cx.notify();
  });
  view.titleInput.on("blur", (_e, cx) => {
    if (view.lp.focusField === "until") view.lp.focusField = null;
    cx.notify();
  });

  view.bodyInput.on("change", (_e, cx) => {
    view.lp.reason = view.bodyInput.value();
    cx.notify();
  });
  view.bodyInput.on("focus", (_e, cx) => {
    view.lp.focusField = "reason";
    cx.notify();
  });
  view.bodyInput.on("blur", (_e, cx) => {
    if (view.lp.focusField === "reason") view.lp.focusField = null;
    cx.notify();
  });

  view.handle = cx.focus_handle();
  view.titleInput.focus();
  cx.timer.after(140, () => view.titleInput?.focus());
}

export function saveLoopEditor(view, p, cx) {
  const lp = view.lp;
  const until = (view.titleInput?.value() ?? lp.until ?? "").trim();
  const space = spaces().find((s) => s.id === lp.spaceId) ?? spaces().find((s) => s.active);
  if (!space) {
    closeOverlay(p.overlay);
    return;
  }
  cx.spawn(async () => {
    await updateLoopEdge(space, lp.edgeId, {
      until,
      maxIterations: lp.maxIterations,
    });
    closeOverlay(p.overlay);
  });
}

export function renderLoopEditor(view, p) {
  const t = theme();
  const lp = view.lp;
  const board = getBoardById(lp.spaceId);
  const space = spaces().find((s) => s.id === lp.spaceId) ?? spaces().find((s) => s.active);
  const edge = board ? boardEdges(board).find((e) => e.id === lp.edgeId) : null;
  if (!board || !edge) return div();

  const cycleNodes = computeLoopNodes(board, edge);
  const entryCard = board.cards.find((c) => c.id === edge.to);
  const gateCard = board.cards.find((c) => c.id === edge.from);
  const cyclePath = cycleNodes.length
    ? `${cycleNodes.map((c) => `#${c.code}`).join(" → ")} ↺ #${entryCard?.code ?? "?"}`
    : `#${entryCard?.code ?? "?"} → #${gateCard?.code ?? "?"} ↺ #${entryCard?.code ?? "?"}`;
  const history = Array.isArray(edge.history) ? edge.history : [];
  const curIter = Math.max(1, Number(edge.iteration) || 1);
  const maxIter = Math.max(1, Number(lp.maxIterations) || DEFAULT_LOOP_MAX);
  const atLimit = curIter >= maxIter;

  const pill = (id, label, active, color, onClick) =>
    h_flex()
      .id(id)
      .h(26)
      .px(10)
      .items_center()
      .rounded(7)
      .border_1()
      .border_color(active ? color : t.border)
      .bg(active ? withAlpha(color, "24") : t.raised)
      .text_size(11.5)
      .font_medium()
      .text_color(active ? color : t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(active ? withAlpha(color, "32") : t.hover))
      .on_click(onClick)
      .child(label);

  const btn = (id, label, style, onClick) => {
    const primary = style === "primary";
    const danger = style === "danger";
    const success = style === "success";
    return h_flex()
      .id(id)
      .h(30)
      .px(12)
      .items_center()
      .rounded(7)
      .border_1()
      .border_color(
        primary
          ? t.solid
          : danger
            ? withAlpha(t.ansi1, "66")
            : success
              ? withAlpha(t.done, "66")
              : t.input,
      )
      .bg(
        primary
          ? t.solid
          : danger
            ? withAlpha(t.ansi1, "1a")
            : success
              ? withAlpha(t.done, "1f")
              : t.raised,
      )
      .text_color(
        primary ? t.solid_foreground : danger ? t.ansi1 : success ? t.done : t.foreground,
      )
      .text_size(12)
      .font_medium()
      .cursor_pointer()
      .hover((s) => s.opacity(0.88))
      .on_click(onClick)
      .child(label);
  };

  return v_flex()
    .id("canvas-loop-editor")
    .track_focus(view.handle)
    .on_key_down((e, cx) => {
      if (e.key === "escape") {
        closeOverlay(p.overlay);
        cx.stop_propagation();
      } else if (e.key === "enter" && (e.modifiers?.control || e.modifiers?.platform)) {
        cx.stop_propagation();
        saveLoopEditor(view, p, cx);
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
        .child(
          div()
            .px(7)
            .py(2)
            .rounded(5)
            .bg(withAlpha(t.ansi5 ?? t.accent, "24"))
            .text_size(11.5)
            .font_semibold()
            .text_color(t.ansi5 ?? t.accent)
            .child(`↻ ${edge.loopId || "L-01"}`),
        )
        .child(
          div()
            .flex_1()
            .truncate()
            .text_size(13)
            .font_semibold()
            .child(cyclePath),
        )
        .child(div().text_size(11).text_color(t.dim).child("Esc")),
    )
    .child(
      v_flex()
        .gap(5)
        .child(div().text_size(11).text_color(t.dim).child("Condição de saída (until)"))
        .child(
          div()
            .id("lp-until-wrap")
            .h(36)
            .px(10)
            .flex()
            .items_center()
            .rounded(8)
            .border_1()
            .border_color(lp.focusField === "until" ? t.accent : t.input)
            .bg(t.background)
            .cursor_text()
            .child(Input.new(view.titleInput).w_full().text_size(12.3).text_color(t.foreground)),
        ),
    )
    .child(
      v_flex()
        .gap(6)
        .child(
          h_flex()
            .items_center()
            .justify_between()
            .child(div().text_size(11).text_color(t.dim).child("Limite de iterações (max_iterations)"))
            .child(
              div()
                .text_size(11)
                .text_color(atLimit ? t.ansi1 : t.muted)
                .child(`Iteração atual: ${curIter}/${maxIter}`),
            ),
        )
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .children(
              [3, 5, 8, 10].map((n) =>
                pill(`lp-max-${n}`, String(n), lp.maxIterations === n, t.accent, (_e, cx) => {
                  lp.maxIterations = n;
                  cx.notify();
                }),
              ),
            )
            .child(div().flex_1())
            .child(
              pill("lp-max-dec", "−", false, t.muted, (_e, cx) => {
                lp.maxIterations = Math.max(1, lp.maxIterations - 1);
                cx.notify();
              }),
            )
            .child(div().px(4).text_size(12).font_semibold().child(String(lp.maxIterations)))
            .child(
              pill("lp-max-inc", "+", false, t.muted, (_e, cx) => {
                lp.maxIterations = Math.min(50, lp.maxIterations + 1);
                cx.notify();
              }),
            ),
        ),
    )
    .child(
      v_flex()
        .gap(6)
        .p(10)
        .rounded(8)
        .border_1()
        .border_color(t.border)
        .bg(t.background)
        .child(div().text_size(11).text_color(t.dim).child("Controle de rodada"))
        .child(
          div()
            .id("lp-reason-wrap")
            .h(32)
            .px(9)
            .flex()
            .items_center()
            .rounded(6)
            .border_1()
            .border_color(lp.focusField === "reason" ? t.accent : t.input)
            .bg(t.popover)
            .cursor_text()
            .child(Input.new(view.bodyInput).w_full().text_size(11.8).text_color(t.foreground)),
        )
        .child(
          h_flex()
            .gap(8)
            .pt(2)
            .child(
              btn("lp-retry", "↻ Nova iteração (reabrir p/ Todo)", "normal", (_e, cx) => {
                if (!space) return;
                const reason = (view.bodyInput?.value() ?? lp.reason ?? "").trim();
                const until = (view.titleInput?.value() ?? lp.until ?? "").trim();
                cx.spawn(async () => {
                  await updateLoopEdge(space, lp.edgeId, { until, maxIterations: lp.maxIterations });
                  const res = await retryLoop(space, lp.edgeId, reason);
                  notify({
                    title: res?.reachedLimit
                      ? `Loop ${edge.loopId}: limite (${res.maxIterations}) atingido`
                      : `Loop ${edge.loopId}: iteração ${res?.iteration}/${res?.maxIterations}`,
                    body: "Cards do ciclo reabertos para Todo",
                    level: res?.reachedLimit ? "warning" : "info",
                    timeout: 2400,
                  });
                  closeOverlay(p.overlay);
                });
              }),
            )
            .child(div().flex_1())
            .child(
              btn("lp-pass", "✓ Aprovar saída", "success", (_e, cx) => {
                if (!space) return;
                const until = (view.titleInput?.value() ?? lp.until ?? "").trim();
                cx.spawn(async () => {
                  await updateLoopEdge(space, lp.edgeId, { until, maxIterations: lp.maxIterations });
                  await passLoop(space, lp.edgeId);
                  notify({
                    title: `Loop ${edge.loopId} aprovado`,
                    body: `#${gateCard?.code ?? "gate"} marcado como Done`,
                    level: "info",
                    timeout: 2000,
                  });
                  closeOverlay(p.overlay);
                });
              }),
            ),
        ),
    )
    .when(history.length > 0, (el) =>
      el.child(
        v_flex()
          .gap(3)
          .child(div().text_size(10.5).text_color(t.dim).child("Últimas rodadas"))
          .children(
            history.slice(-3).map((h, idx) =>
              div()
                .id(`lp-hist-${idx}`)
                .truncate()
                .text_size(10.5)
                .text_color(t.muted)
                .child(
                  `• Iteração ${h.iteration} → ${h.nextIteration}${h.reason ? `: ${h.reason}` : ""}`,
                ),
            ),
          ),
      ),
    )
    .child(div().flex_1())
    .child(
      h_flex()
        .gap(8)
        .items_center()
        .child(
          btn("lp-delete", "Remover loop", "danger", (_e, cx) => {
            if (!space) return;
            cx.spawn(async () => {
              await disconnectEdge(space, lp.edgeId);
              closeOverlay(p.overlay);
            });
          }),
        )
        .child(div().flex_1())
        .child(btn("lp-cancel", "Cancelar", "normal", () => closeOverlay(p.overlay)))
        .child(btn("lp-save", "Salvar", "primary", (_e, cx) => saveLoopEditor(view, p, cx))),
    );
}
