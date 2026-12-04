// Context menu popup for a Canvas card (short right-click without dragging).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, closeOverlay, openOverlay, theme, notify } from "herdr";
import {
  getBoardById,
  boardEdges,
  updateCard,
  deleteCard,
  deleteCards,
  archiveCards,
  duplicateCard,
  clearCardEdges,
  nextStatus,
  statusMeta,
  formatCardReference,
  syncCardMarkdown,
  enqueuePanelAction,
  buildLiveAgentMap,
  unassignCardAgent,
  isDetachedWindow,
} from "./store.js";

function menuSelection(board, card, rawIds) {
  const list = Array.isArray(rawIds) ? rawIds : [];
  if (list.length > 1 && list.includes(card.id)) {
    const valid = new Set(board.cards.map((c) => c.id));
    const filtered = list.filter((id) => valid.has(id));
    if (filtered.length > 1) return filtered;
  }
  return [card.id];
}

function menuEntries(board, card, rawSelectedIds) {
  const sel = menuSelection(board, card, rawSelectedIds);
  const multi = sel.length > 1;
  const nextSt = statusMeta(nextStatus(card.status)).label;
  const edgeCount = boardEdges(board).filter((e) => e.from === card.id || e.to === card.id).length;
  const archiveLabel = card.archived
    ? multi
      ? `Restaurar ${sel.length} selecionados`
      : "Restaurar do arquivo"
    : multi
      ? `Arquivar ${sel.length} selecionados`
      : "Arquivar card";
  const deleteLabel = multi ? `Excluir ${sel.length} selecionados` : "Excluir card";
  const agentAddr = card.agent?.terminal;
  const agentAlive = Boolean(agentAddr && buildLiveAgentMap().has(agentAddr));
  const agentEntries = agentAddr
    ? [
        ...(agentAlive ? [{ id: "focus-agent", label: `Focar terminal ${agentAddr}`, sep: true }] : []),
        { id: "unassign-agent", label: "Desvincular agente", sep: !agentAlive },
      ]
    : [];
  return [
    { id: "edit", label: "Editar card" },
    { id: "connect", label: "Conectar dependência →" },
    ...(edgeCount > 0 ? [{ id: "autoflow", label: "Auto-flow deste fluxo" }] : []),
    ...(edgeCount > 0 ? [{ id: "disconnect", label: `Remover conexões (${edgeCount})` }] : []),
    { id: "paste", label: "Colar ref no terminal focado", sep: true },
    { id: "copy", label: "Copiar referência" },
    ...agentEntries,
    { id: "status", label: `Mover para ${nextSt}`, sep: true },
    { id: "dup", label: "Duplicar card" },
    { id: "archive", label: archiveLabel, sep: true },
    { id: "delete", label: deleteLabel, danger: true },
  ];
}

export function initMenu(view, _p, cx) {
  view.menuAt = 0;
  view.handle = cx.focus_handle();
  view.handle.focus();
}

// Chosen by id: entries come and go with the agent's liveness, so positions are not stable.
export function runMenuChoice(view, p, itemId, cx) {
  const board = getBoardById(p.spaceId);
  const card = board?.cards.find((c) => c.id === p.cardId);
  const space = spaces().find((s) => s.id === p.spaceId) ?? spaces().find((s) => s.active);
  if (!board || !card || !space) {
    closeOverlay(p.overlay);
    return;
  }
  const item = menuEntries(board, card, p.selectedIds).find((it) => it.id === itemId);
  const selIds = menuSelection(board, card, p.selectedIds);
  if (!item) return;

  switch (item.id) {
    case "edit":
      closeOverlay(p.overlay);
      openOverlay({
        mod: "canvas",
        kind: "dialog",
        width: 560,
        height: 690,
        props: { role: "editor", spaceId: space.id, cardId: card.id },
      });
      break;
    case "connect":
      enqueuePanelAction({ kind: "startConnect", cardId: card.id });
      closeOverlay(p.overlay);
      break;
    case "autoflow":
      enqueuePanelAction({ kind: "autoFlowComponent", spaceId: space.id, cardId: card.id });
      closeOverlay(p.overlay);
      break;
    case "disconnect":
      cx.spawn(async () => {
        await clearCardEdges(space, card.id);
        closeOverlay(p.overlay);
      });
      break;
    case "paste": {
      if (isDetachedWindow()) {
        enqueuePanelAction({
          kind: "pasteCard",
          space,
          board,
          card,
          target: { pane: null, terminal: null, label: "janela principal" },
        });
        closeOverlay(p.overlay);
        break;
      }
      const f = focused();
      const activeTab = space.tabs?.find((t) => t.active);
      const tabPanes = panes().filter((pn) => pn.tab === activeTab?.id && pn.terminal);
      const target = tabPanes.find((pn) => pn.pane === f?.pane) ?? tabPanes[0];
      const ref = formatCardReference(board, card);
      if (!target) {
        cx.write_to_clipboard(ref);
        closeOverlay(p.overlay);
        notify({
          title: `Referência #${card.code} copiada`,
          body: "Nenhum terminal ativo na aba",
          level: "warning",
          timeout: 2200,
        });
        break;
      }
      enqueuePanelAction({
        kind: "pasteCard",
        space,
        board,
        card,
        target: {
          pane: target.pane,
          terminal: target.terminal,
          label: target.name || target.program?.name || target.title || target.terminal,
        },
      });
      closeOverlay(p.overlay);
      break;
    }
    case "copy": {
      const ref = formatCardReference(board, card);
      cx.write_to_clipboard(ref);
      cx.spawn(async () => {
        await syncCardMarkdown(board, card, space).catch(() => {});
        closeOverlay(p.overlay);
      });
      notify({
        title: `Referência #${card.code} copiada`,
        body: card.title,
        level: "info",
        timeout: 1800,
      });
      break;
    }
    case "focus-agent": {
      const address = card.agent.terminal;
      const hasPane = Boolean(buildLiveAgentMap().get(address)?.hasPane);
      // The panel runs it, after this popup is gone.
      enqueuePanelAction({ kind: "focusAgent", terminal: address, hasPane });
      closeOverlay(p.overlay);
      break;
    }
    case "unassign-agent":
      cx.spawn(async () => {
        await unassignCardAgent(space, card.id);
        closeOverlay(p.overlay);
      });
      break;
    case "status":
      cx.spawn(async () => {
        await updateCard(space, card.id, { status: nextStatus(card.status) });
        closeOverlay(p.overlay);
      });
      break;
    case "dup":
      cx.spawn(async () => {
        await duplicateCard(space, card.id);
        closeOverlay(p.overlay);
      });
      break;
    case "archive": {
      const nextArchived = !card.archived;
      cx.spawn(async () => {
        const count = await archiveCards(space, selIds, nextArchived);
        enqueuePanelAction({ kind: "clearSelection" });
        closeOverlay(p.overlay);
        if (count > 0) {
          notify({
            title: nextArchived
              ? count === 1 ? `Card #${card.code} arquivado` : `${count} cards arquivados`
              : count === 1 ? `Card #${card.code} restaurado` : `${count} cards restaurados`,
            body: count === 1 ? card.title : `${space.name}`,
            level: "info",
            timeout: 1800,
          });
        }
      });
      break;
    }
    case "delete":
      cx.spawn(async () => {
        if (selIds.length > 1) {
          await deleteCards(space, selIds);
        } else {
          await deleteCard(space, card.id);
        }
        enqueuePanelAction({ kind: "clearSelection" });
        closeOverlay(p.overlay);
      });
      break;
  }
}

export function renderMenu(view, p) {
  const t = theme();
  const board = getBoardById(p.spaceId);
  const card = board?.cards.find((c) => c.id === p.cardId);
  if (!card) return div();
  const items = menuEntries(board, card, p.selectedIds);
  const selIds = menuSelection(board, card, p.selectedIds);

  return v_flex()
    .id("canvas-card-menu")
    .track_focus(view.handle)
    .w_full()
    .min_h(0)
    .p(5)
    .bg(t.popover)
    .text_size(12.5)
    .on_key_down((e, cx) => {
      if (e.key === "down") view.menuAt = (view.menuAt + 1) % items.length;
      else if (e.key === "up") view.menuAt = (view.menuAt + items.length - 1) % items.length;
      else if (e.key === "enter") runMenuChoice(view, p, items[view.menuAt]?.id, cx);
      else if (e.key === "escape") closeOverlay(p.overlay);
      else return;
      cx.notify();
    })
    .child(
      h_flex()
        .px(8)
        .py(5)
        .gap(6)
        .items_center()
        .border_b(1)
        .border_color(t.border)
        .mb(4)
        .child(
          div()
            .text_size(11)
            .font_semibold()
            .text_color(t.muted)
            .child(selIds.length > 1 ? `${selIds.length} selecionados` : `#${card.code}`),
        )
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(11)
            .text_color(t.dim)
            .child(selIds.length > 1 ? `incl. #${card.code}` : card.title),
        ),
    )
    .children(
      items.map((it, i) =>
        v_flex()
          .when(Boolean(it.sep), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
          .child(
            h_flex()
              .id(`cm-${it.id}`)
              .h(30)
              .px(8)
              .rounded(7)
              .items_center()
              .cursor_pointer()
              .text_color(it.danger ? t.ansi1 : t.foreground)
              .when(i === view.menuAt, (el) => el.bg(t.selected))
              .hover((s) => s.bg(t.hover))
              .on_click((_e, cx) => runMenuChoice(view, p, it.id, cx))
              .child(it.label),
          ),
      ),
    );
}
