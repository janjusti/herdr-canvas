---
name: herdr-canvas
description: >-
  Create, connect, update, arrange, and track task, feature, fix, and idea cards
  with directed dependencies on the user's Herdr Canvas panel for a space. Use
  when asked to put tasks, dependency graphs, or plans on the Herdr canvas,
  track work visually in Herdr, update card status/checklists, or when a prompt
  includes a `[herdr-canvas-skill ...]` or `[card #C-XX ...]` reference.
---

# Herdr Canvas

Manage spatial cards and directed dependency arrows (`A → B`) on the user's
Herdr **Canvas** side panel. Changes written by the CLI reload live in Herdr
within milliseconds and sync to Markdown files under
`~/.config/herdr-app/data/canvas/cards/` (including `depends_on` and `blocks`
frontmatter fields).

## CLI

Run `herdr-canvas` (or `python3 ~/.agents/skills/herdr-canvas/scripts/canvas_cli.py`).

### Inspect spaces, cards, and dependencies

```bash
herdr-canvas spaces
herdr-canvas list
herdr-canvas list --space <space-id-or-name> --json
herdr-canvas show C-01 --space <space-id>         # metadata + full body/checklist + loops + images
herdr-canvas show C-01 --space <space-id> --json
```

When `--space` is omitted, the CLI picks the space matching `$PWD` (excluding
`$HOME`), falling back to Herdr's currently active space. When the user drops a
`[herdr-canvas-skill · space: "<name>" (<space-id>) ...]` reference, pass
`--space <space-id>` explicitly so cards land on the exact board they see.

### Create cards (with optional dependencies)

```bash
# Root prerequisite card
herdr-canvas add \
  --space <space-id> \
  --type feature \
  --status doing \
  --priority high \
  --title "Definir contrato da API" \
  --body "Schema OpenAPI e endpoints base.\n- [x] Rotas\n- [ ] Validação"

# Parallel dependent cards (automatically connects C-01 -> new card and places to the right)
herdr-canvas add --space <space-id> --type task --after C-01 \
  --title "Implementar backend" \
  --body "Handlers e persistência."

herdr-canvas add --space <space-id> --type task --after C-01 \
  --title "Implementar frontend" \
  --body "Tela e integração HTTP."

# Join / fan-in card waiting on BOTH parallel branches
herdr-canvas add --space <space-id> --type task --after C-02 --after C-03 \
  --title "Testes end-to-end e release" \
  --body "Validar fluxo completo integrado."
```

Valid values:
- `--type`: `idea` | `feature` | `fix` | `task` | `check` (use `check` for deterministic quality gates / validation steps)
- `--status`: `todo` | `doing` | `done`
- `--priority`: `low` | `med` | `high`

### Connect, disconnect, and cyclic loops

Direction `FROM → TO` means **`FROM` must finish before `TO`** (`TO` depends on `FROM`).
For cyclic review/test loops (`entry → ... → gate ↺ entry` until a condition passes):

```bash
herdr-canvas connect C-01 C-02 --space <space-id>
herdr-canvas disconnect C-01 C-02 --space <space-id>
herdr-canvas disconnect C-02 --all --space <space-id>

# Create/update a loop back-edge from gate -> entry (default max_iterations: 5)
herdr-canvas loop C-08 C-06 --until "Testes E2E e lint verdes" --max 5 --space <space-id>
# On failed check: increments iteration, appends log at bottom of .md, reopens cycle cards to todo
herdr-canvas loop-retry C-08 --reason "Falhou teste de contrato" --space <space-id>
# Selective reopen (keeps other parallel done cards untouched; gate is always reopened):
herdr-canvas loop-retry C-08 --reopen C-06,C-07 --reason "Ajuste só em backend/frontend" --space <space-id>
herdr-canvas loop-retry C-08 --only-gate --reason "Reexecutar apenas o gate" --space <space-id>
# On passed check: marks gate done and satisfies loop
herdr-canvas loop-pass C-08 --space <space-id>
```

Loop metadata is synced into each cycle card's Markdown frontmatter under `loops:` (`role: entry | step | gate`, `nodes`, `until`, `iteration`, `max_iterations`, `on_fail`/`on_pass`), with retry history appended at the bottom under `<!-- canvas-loop-log -->`.

Visual semantics on the Canvas:
- Arrows turn **green** once the prerequisite card is marked `done` (unblocked).
- Dependent cards with unfinished prerequisites display a `← #C-XX` waiting badge.

### Update progress, checklists, and status

```bash
herdr-canvas update C-01 --space <space-id> --status doing
herdr-canvas update C-01 --space <space-id> --check "Validação"
herdr-canvas update C-01 --space <space-id> --append "Concluído." --status done
herdr-canvas attach-image C-01 /path/to/shot1.png /path/to/shot2.png --mention --space <space-id>
```

Cards may reference screenshots/images as `[imagem N]` in their Markdown body; the actual files live right alongside the cards under `~/.config/herdr-app/data/canvas/cards/<spaceSlug>/refs/` and their exact paths are listed under `<!-- canvas-images -->` at the bottom of the card's `.md` file.

### Link cards to agent terminals

A linked card shows a live pill on the Canvas (working, needs you, idle, or
closed); clicking it focuses that terminal. Dragging a card onto a terminal
links it automatically.

```bash
herdr-canvas assign C-01 "$HC_TERMINAL_ID" --space <space-id>   # the terminal you run in
herdr-canvas assign C-02 t7 --label "claude t7" --space <space-id>
herdr-canvas unassign C-01 --space <space-id>
```

Pass a terminal address (`t7`, or `machine/t7`), not its name. The link is
stored as `agent: <terminal>` in the card's frontmatter and as `agent` in
`list --json`.

### Move, arrange, and delete

```bash
herdr-canvas move C-02 --space <space-id> --x 276 --y 16
herdr-canvas arrange --space <space-id> --group-by deps    # topological left->right layers
herdr-canvas arrange --space <space-id> --group-by status
herdr-canvas arrange --space <space-id> --group-by type
herdr-canvas arrange --space <space-id>                    # auto: deps if edges exist, else grid
herdr-canvas archive C-01 C-02 --space <space-id>          # hide completed cards into Arquivados
herdr-canvas unarchive C-01 --space <space-id>             # restore from Arquivados
herdr-canvas list --space <space-id> --archived            # list archived cards
herdr-canvas delete C-03 --space <space-id>
```

## Positioning & Dependency Graph Guidelines

Cards are `264px` wide and snap to an `8px` grid. Follow these rules so graphs
and boards stay immediately readable:

1. **Inspect before adding**: run `herdr-canvas list --space <id>` to avoid
   duplicates and learn existing codes and coordinates.
2. **Model sequential vs. parallel work explicitly**:
   - **Sequential chain**: `C-01 → C-02 → C-03` via `--after` on each step.
   - **Parallel fan-out + join**: connect one root to multiple parallel cards (`--after C-01` on each), then connect all parallel branches into a final integration/validation card (`--after C-02 --after C-03`).
   - Finish multi-card graphs with `herdr-canvas arrange --space <id> --group-by deps` so connected flows align cleanly left-to-right (`340px` column stride: `x = 16, 356, 696…`, `32px` vertical gaps, connected components separated from standalone cards) with minimal arrow crossings.
3. **Standalone boards (no dependencies)**: omit `--x`/`--y` for auto-placement,
   use `--near <CODE> --side below|right` for related items, or `--column N`
   for lanes.
4. **Keep cards scannable**: concise title (<= 60 chars), brief body, and
   `- [ ]` checklists for multi-step cards so progress shows as `☑ done/total`.

## Tracking Workflow for Agents

1. Create the dependency graph with `--status todo` (and `--status doing` for active work).
   When you or a helper agent picks up a card, `assign` it to that terminal.
2. As prerequisites finish, mark them `--status done` — outgoing arrows turn green and unblock downstream tasks visually.
3. Tick checklist items with `--check "<substring>"` as milestones complete.
