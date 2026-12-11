---
name: ars
description: Pull structured visual review remarks from the local AgentRemarkSystem (.ars/ars.db), inspect attached reference images, apply fixes in the codebase, and resolve remarks with a verification note. Use whenever the user asks to fix ARS remarks, handle review annotations, or run `ars pull` / `ars resolve`.
---

# ARS (AgentRemarkSystem) Workflow

Use `ars` to pull structured human feedback on Web pages and design images from the nearest `.ars/ars.db`, fix each issue accurately, and write back resolution notes.

## Standard Fix Loop

1. **Pull open remarks (single batch call):**
   ```bash
   ars pull --status open --format md
   ```
   Or target specific remark numbers when requested:
   ```bash
   ars pull --ids 1,2,3 --format md
   ```
   Use `--format json` when you need raw structured fields.

2. **Inspect every attached reference image before editing code:**
   - Each remark lists attachments with exact absolute paths (`abs_path`).
   - Call `read_file` on every referenced attachment path (and on the target image path for `image` targets) so you actually see the visual reference or mockup.
   - Never guess what an image shows without reading it.

3. **Locate the exact UI / asset source using anchor metadata:**
   - **Web anchors (`web-element`, `web-region`, `web-page`)**: use `route_or_ref`, `selector`, `fallbackSelectors`, `sectionTitle`, `textExcerpt`, and `rect`/`viewport` to pinpoint the exact component and styles.
   - **Image anchors (`image-point`, `image-region`, `image-page`)**: use `xPct`/`yPct` (and `wPct`/`hPct` + pixel coordinates against `naturalWidth x naturalHeight`) on the target image to identify the exact region.

4. **Mark long-running items `in_progress` (optional):**
   ```bash
   ars status <seq_no> in_progress
   ```

5. **Implement the fix & verify:**
   - Fix root causes cleanly (layout, copy, visual polish, motion, interaction, or bug).
   - Run relevant typecheck/tests or verify the rendered output.

6. **Resolve completed remarks with a concise note:**
   ```bash
   ars resolve <seq_no...> --note "<what changed, file(s) touched, and how verified>"
   ```
   - Resolve multiple remarks fixed together in one command (e.g., `ars resolve 1 2 --note "..."`).
   - Do not mark a remark `resolved` if it is blocked or unverified; use `ars status <seq_no> in_progress --note "..."` instead and explain the blocker to the user.

## Quick Command Reference

| Command | Purpose |
| --- | --- |
| `ars list [--status open\|in_progress\|resolved\|dismissed\|all]` | Compact overview table of remarks |
| `ars pull [--status open] [--format md\|json] [--ids 1,2]` | Batch-export remarks with anchors and absolute attachment paths |
| `ars resolve <seq_no...> --note "<summary>"` | Mark remarks `resolved` and record `agent_reply` |
| `ars status <seq_no> <status> [--note "<text>"]` | Update a remark's status (`open`, `in_progress`, `resolved`, `dismissed`) |
| `ars add-image <path...>` | Register local design/mockup images as annotatable targets |
| `ars guide` | Print machine-friendly CLI & schema quick reference |

## Statuses, Categories & Severities

- **Statuses**: `open` | `in_progress` | `resolved` | `dismissed`
- **Categories**: `layout` | `visual` | `copy` | `motion` | `interaction` | `bug` | `other`
- **Severities**: `blocker` | `normal` | `nit`
