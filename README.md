# ARS — AgentRemarkSystem

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-workspace-F69220.svg)](https://pnpm.io/)
[![SQLite](https://img.shields.io/badge/SQLite-WAL-003B57.svg)](https://www.sqlite.org/)

**English** | [简体中文](./README.zh-CN.md)

**ARS (AgentRemarkSystem)** is a local-first, zero-intrusion visual, video, and audio review annotation system designed for human-in-the-loop AI coding workflows.

Instead of describing UI tweaks, layout bugs, design discrepancies, or video/audio/transcript issues in vague chat prompts, reviewers pin structured remarks directly onto **live Web pages**, **design images/mockups**, **local videos**, and **standalone audio files** in a dark drafting workbench. All feedback is persisted in a per-project SQLite database (`.ars/ars.db`) and pulled by your AI Coding Agent in a single `ars pull` command — complete with CSS selectors, coordinates, waveform timestamps/ranges, reference screenshots, auto-captured video frame snapshots, and inline transcript diffs — then closed out via `ars resolve --note`.

---

## Why ARS?

- **Zero-intrusion Web review**: A standalone local reverse proxy (`:4322 -> targetUrl`) injects a Shadow DOM-isolated annotation overlay into any local dev server (Next.js, Vite, Astro, etc.) while preserving WebSocket/HMR. No SDK install or app code changes required (with a 1-line `<script>` embed fallback).
- **Unified multi-target review**: Annotate **Web pages**, **static design images**, **local videos**, and **standalone audio files** in one workbench with the same remark status machine and Agent CLI loop.
- **Built for AI Coding Agents**: `ars pull --status open --format md` outputs deterministic, machine-friendly Markdown or JSON with exact anchors and local attachment `abs_path`s so agents can inspect visuals via `read_file`, apply fixes, and write back resolution notes (`agent_reply`) that surface directly in the workbench for human acceptance or reopen.
- **Per-project isolation & zero media duplication**: Every workspace keeps its own `.ars/ars.db` (SQLite WAL) and `.ars/attachments/`, auto-ignored via `.gitignore`. Large local video and audio files are indexed by path and streamed via HTTP `206 Partial Content` without copying.
- **Local-only security by default**: Strict `Host` (DNS rebinding), `Origin` (CSRF), `Content-Type`, body size (`35 MiB`), and `realpathSync` path-containment guards protect every local API endpoint.

---

## Architecture & Closed Loop

```mermaid
flowchart LR
  H["Human Reviewer"] -->|"Pin / Marquee / Waveform / Edit Transcript"| WB["ARS Workbench (:4321)<br/>+ Reverse Proxy (:4322)<br/>+ Shadow DOM Overlay"]
  WB <-->|"REST API + HTTP 206 Media"| SRV["@ars/server (Hono)"]
  SRV <-->|"SQLite WAL + Attachments"| DB[(".ars/ars.db<br/>.ars/attachments/")]
  DB <-->|"ars pull / ars resolve"| CLI["@ars/cli (ars) + SKILL.md"]
  CLI <-->|"Read Snapshots & Apply Fixes"| AG["AI Coding Agent"]
```

---

## Key Features

### 1. Live Web Page Review
- **Zero-intrusion proxy**: Strips `X-Frame-Options` and CSP `frame-ancestors`, allows local ARS overlay origins in CSP, injects `overlay.global.js` into HTML responses, and transparently proxies WebSocket/HMR upgrades.
- **Shadow DOM isolation**: Overlay UI lives inside a dedicated `ShadowRoot` so host styles never bleed in, and selector generation ignores overlay nodes.
- **Rich anchors & SPA tracking**: Captures primary CSS selectors, fallback selectors, section title, text excerpt, bounding rect, viewport, scroll offsets, and SPA route changes.
- **Drafting workbench**: Responsive viewport presets, custom viewport sizing, drafting rulers, and live pin synchronization between the iframe and sidebar.

### 2. Image & Design Mockup Review
- Register local images via `ars add-image <paths...>` or upload/paste directly inside the workbench.
- Pan/zoom canvas with point (`image-point`) and marquee region (`image-region`) annotations stored as resolution-independent percentage coordinates (`xPct`, `yPct`, `wPct`, `hPct`) alongside natural pixel dimensions.

### 3. Video & Transcript Review
- **Zero-copy local indexing**: Register single or multiple videos via `ars add-video` or batch `ars import-videos <manifest.json>` (supports `.srt`, `.vtt`, and JSON segments; automatically probes metadata via `ffprobe` when installed).
- **Idempotent re-import**: Re-running `ars import-videos` merges segments and AI markers in-place inside a SQLite transaction, preserving human inline edits (`editedText`), approval flags, and user-created markers.
- **Frame-accurate canvas & auto snapshots**: Pausing on annotation, frame-by-frame stepping, `MM:SS.mmm / F#` readout, `video-point` / `video-region` pins, and automatic offscreen `<canvas>` frame PNG snapshot attachment on submit.
- **Dual-track timeline**: Separate tracks for AI highlight markers (`quote`, `question`, `highlight`, `chapter`, `issue`, `other` — with 1-click convert to remark) and human review remarks.
- **Synced transcript editor**: Auto-scrolling subtitle track with click-to-seek, inline editing with original vs. edited diff display, per-segment approval & progress counter, and automatic `## Transcript Edits` diff export in `ars pull`.

### 4. Standalone Audio & Waveform Review
- **Zero-copy local indexing**: Register single or multiple audio files via `ars add-audio` or batch `ars import-audios <manifest.json>` (supports `.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.flac`, `.opus`, `.webm` plus `.srt`/`.vtt`/`.json` transcripts; auto-probes `durationMs`, `sampleRate`, `channels`, and `bitrate` via `ffprobe` when installed).
- **High-DPI waveform canvas & region looping**: Real Web Audio API waveform decoding (with graceful fallback), point pins (`audio-point`), drag-to-select time ranges (`audio-region`) with one-click region loop playback, transport controls (`Space`, `-5s`/`+5s`, `0.75x–2x` speed, volume/mute), and separate tracks for AI highlight pins and user remarks.
- **Synced transcript editor & diff export**: Reuses the synchronized inline-editable transcript panel with approval tracking; unapproved transcript edits are exported under `## Transcript Edits` in `ars pull` even when all remarks are resolved.

### 5. Fast Keyboard-First Annotation UX
- `C` — Element / Point pin mode
- `R` — Region marquee mode
- `H` — Toggle pin visibility
- `Esc` — Exit annotation mode
- `⌘+Enter` / `Ctrl+Enter` — Submit remark
- `⌘V` / `Ctrl+V` — Paste reference screenshots directly into the composer (up to 6 images, persisted atomically with the remark)
- Inline quick commands inside the composer: type `c` or `/c` for category (`layout`, `visual`, `copy`, `motion`, `interaction`, `bug`, `other`) and `p` or `/p` for severity (`blocker`, `normal`, `nit`)

---

## Quick Start

### Prerequisites
- **Node.js** `>= 20` (tested with Node 24)
- **pnpm** (`corepack enable` or `npm i -g pnpm`)
- **Optional**: `ffprobe` (from FFmpeg) for automatic video duration/FPS/resolution probing

### 1. Clone, Build & Link `ars` Globally

```bash
git clone https://github.com/MICAHFANG/agent-remark-system.git
cd agent-remark-system
pnpm install
pnpm build
pnpm --filter @ars/cli link --global
```

Verify the installation:

```bash
ars --version
ars guide
```

> If you prefer not to link globally, invoke the binary directly via `node /path/to/agent-remark-system/packages/cli/dist/bin.js <command>`.

### 2. Install the Built-in Agent Skill (Optional but Recommended)

Install [`skills/ars/SKILL.md`](./skills/ars/SKILL.md) so your AI Coding Agent knows how to pull remarks, inspect attachment paths, import videos, and write back resolutions automatically:

```bash
ars skill install
# Or specify a custom skills root directory:
ars skill install --dir ~/.agents/skills
```

### 3. Initialize & Start Reviewing a Project

Inside your target project directory:

```bash
# Initialize .ars/ars.db and add .ars/ to .gitignore
ars init --target http://localhost:3000

# Start the workbench UI (:4321) and reverse proxy (:4322 -> target)
ars serve
```

Open `http://localhost:4321` in your browser and start pinning remarks.

### 4. Agent Fix & Resolution Loop

Ask your AI Coding Agent to handle open ARS remarks (or run the commands directly):

```bash
# 1. Inspect open remarks, anchors, attachment abs_path, and unapproved transcript diffs
ars pull --status open --format md

# 2. (Optional) Mark an item in progress
ars status 1 in_progress

# 3. After applying fixes & inspecting referenced images, resolve with a concise summary
ars resolve 1 2 --note "Fixed hero card spacing in Hero.tsx and updated CTA copy; verified via typecheck & preview."
```

In the workbench UI, resolved remarks display the agent's fix note (`agent_reply`) for human verification or one-click reopen.

---

## Video Review Workflow

### Register a Single Video with Subtitles

```bash
ars add-video path/to/lesson-01.mp4 \
  --title "Lesson 1: Overview" \
  --subtitles path/to/lesson-01.srt \
  --fps 24
```

### Batch Import Multiple Videos with AI Highlight Markers

Prepare a `VideoImportManifest` JSON file (paths resolve relative to the manifest directory):

```json
{
  "version": 1,
  "videos": [
    {
      "path": "output/lesson-01.mp4",
      "title": "Lesson 1: Core Architecture",
      "fps": 24,
      "durationMs": 129547,
      "width": 1280,
      "height": 720,
      "segments": [
        {
          "seqNo": 1,
          "startMs": 5900,
          "endMs": 8210,
          "startFrame": 142,
          "endFrame": 197,
          "speaker": "Host",
          "originalText": "Welcome to lesson one."
        }
      ],
      "markers": [
        {
          "kind": "quote",
          "label": "Key Takeaway",
          "summary": "Summarizes the core mental model",
          "timeMs": 38818,
          "frame": 932,
          "xPct": 50,
          "yPct": 38,
          "createdBy": "agent"
        }
      ]
    }
  ]
}
```

Import atomically and launch the workbench:

```bash
ars import-videos path/to/manifest.json
ars serve
```

---

## Audio Review Workflow

### Register a Single Audio File with Transcript

```bash
ars add-audio path/to/episode-01.mp3 \
  --title "Episode 1: Intro" \
  --subtitles path/to/episode-01.srt
```

### Batch Import Multiple Audio Files with AI Highlight Markers

```json
{
  "version": 1,
  "audios": [
    {
      "path": "output/episode-01.mp3",
      "title": "Episode 1: Opening",
      "durationMs": 184250,
      "sampleRate": 48000,
      "channels": 2,
      "bitrate": 192000,
      "segments": [
        {
          "seqNo": 1,
          "startMs": 1200,
          "endMs": 4800,
          "speaker": "Host",
          "originalText": "Welcome to episode one."
        }
      ],
      "markers": [
        {
          "kind": "quote",
          "label": "Key Insight",
          "summary": "Strong opening hook for clips",
          "timeMs": 2450,
          "createdBy": "agent"
        }
      ]
    }
  ]
}
```

```bash
ars import-audios path/to/audio-manifest.json
ars serve
```

---

## CLI Reference

All commands automatically walk up parent directories from `cwd` to locate the nearest `.ars/ars.db`.

| Command | Description |
| --- | --- |
| `ars init [--target <url>] [--keep-tracked]` | Initialize `.ars/ars.db`, `.ars/attachments/`, and add `.ars/` to `.gitignore` |
| `ars serve [--target <url>] [--port 4321] [--proxy-port 4322]` | Start the local workbench UI, REST API, and reverse proxy |
| `ars add-image <paths...> [--title <title>]` | Register local design/reference image(s) (`png`, `jpg`, `webp`, `gif`, `svg`) |
| `ars add-video <paths...> [--title <t>] [--data <json>] [--subtitles <srt\|vtt\|json>] [--fps <n>]` | Register local video(s) with optional metadata, subtitles, and markers |
| `ars import-videos <manifest.json>` | Atomically batch-import videos, segments, and AI markers from a JSON manifest |
| `ars add-audio <paths...> [--title <t>] [--data <json>] [--subtitles <srt\|vtt\|json>]` | Register local audio file(s) with optional metadata, transcripts, and AI markers |
| `ars import-audios <manifest.json>` | Atomically batch-import audio files, segments, and AI markers from a JSON manifest |
| `ars list [--status open\|in_progress\|resolved\|dismissed\|all] [--target <id>] [--json]` | Display a compact overview table (or JSON) of remarks |
| `ars pull [--status open] [--format md\|json] [--ids 1,2] [--target <id>]` | Export structured remarks, anchors, attachment paths, and unapproved video/audio `Transcript Edits` |
| `ars resolve <seq_no...> --note "<summary>"` | Mark remark(s) `resolved` and store `agent_reply` |
| `ars status <seq_no> <open\|in_progress\|resolved\|dismissed> [--note "<text>"]` | Update a remark's status |
| `ars guide` | Print a concise, agent-friendly CLI & schema quick reference |
| `ars skill install [--dir <skills-root-dir>]` | Install the built-in `skills/ars/SKILL.md` into your local Agent skills directory |

### Field Enums
- **Status**: `open` · `in_progress` · `resolved` · `dismissed`
- **Category**: `layout` · `visual` · `copy` · `motion` · `interaction` · `bug` · `other`
- **Severity**: `blocker` · `normal` · `nit`
- **Marker Kind**: `quote` · `question` · `highlight` · `chapter` · `issue` · `other`

---

## Local Security Model

Because ARS runs a local HTTP server with access to project remarks and media files, `/api/*` enforces defense-in-depth protections:

- **DNS Rebinding protection**: Validates `Host` is a loopback address (`localhost`, `127.0.0.1`, `[::1]`); rejects others with `403`.
- **CSRF protection**: Non-safe methods (`POST`/`PUT`/`PATCH`/`DELETE`) carrying a non-local `Origin` are rejected with `403`.
- **Strict Content-Type**: Write requests must declare `application/json` or `multipart/form-data` (otherwise `415`).
- **Payload cap**: Request bodies are capped at `35 MiB` (`413`).
- **Path containment**: Attachments, target images, and HTTP `206` video/audio streams resolve exclusively via `fs.realpathSync` against SQLite-registered targets and `.ars/attachments/` — query-parameter paths are never trusted.

---

## Monorepo Structure

```text
agent-remark-system/
├── packages/
│   ├── core/        # @ars/core — Zod contracts (@ars/core/types), Drizzle SQLite WAL DB, repository, subtitle parser, exporter
│   ├── cli/         # @ars/cli — `ars` CLI commands and ffprobe video/audio manifest importers
│   ├── server/      # @ars/server — Hono REST API, static workbench host, reverse proxy, HTTP 206 video/audio streamer
│   ├── overlay/     # @ars/overlay — Shadow DOM isolated annotation overlay (bundled IIFE: dist/overlay.global.js)
│   └── web/         # @ars/web — Vite + React 19 + Tailwind CSS v4 visual, video & audio review workbench
├── skills/
│   └── ars/SKILL.md # Built-in Agent Skill definition
├── LICENSE
└── pnpm-workspace.yaml
```

### Development Commands

```bash
pnpm install       # Install all workspace dependencies
pnpm build         # Build all 5 packages
pnpm typecheck     # Run TypeScript typechecking across all packages
pnpm test          # Run Vitest unit & integration test suites
```

---

## Contributing

Issues and pull requests are welcome! Before opening a PR, please ensure:

```bash
pnpm build && pnpm typecheck && pnpm test
```

## License

Licensed under the [MIT License](./LICENSE).
