---
name: ars
description: Pull structured visual, video, and audio review remarks from the local AgentRemarkSystem (.ars/ars.db), import videos or audio files with synced transcripts/subtitles and AI highlight markers, inspect attached reference or frame snapshot images, apply fixes in the codebase or media pipeline, and resolve remarks with a verification note. Use whenever the user asks to fix ARS remarks, import videos or audios for review, handle review annotations, or run `ars pull` / `ars resolve`.
---

# ARS (AgentRemarkSystem) Workflow

Use `ars` to pull structured human feedback on Web pages, design images, videos, and audio files from the nearest `.ars/ars.db`, fix each issue accurately, and write back resolution notes.

## Standard Fix Loop (Web & Image)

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

---

## Video Annotation Workflow

### Step A — Importing 1 or More Videos for Review

Prepare a `VideoImportManifest` JSON file (or register a single video directly with `.srt`/`.vtt`/`.json` subtitles) without copying large video files into `.ars/`:

```json
{
  "version": 1,
  "videos": [
    {
      "path": "output/lesson-01.mp4",
      "title": "第 1 课：核心方法论",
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
          "speaker": "讲师",
          "originalText": "欢迎来到第一课！"
        }
      ],
      "markers": [
        {
          "kind": "quote",
          "label": "核心金句",
          "summary": "点明本课核心观点",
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

- **`segments`** (frame-synced transcript cues): `startMs`, `endMs`, `originalText`, plus optional `seqNo`, `startFrame`, `endFrame` (auto-derived from `fps` if omitted), `speaker`, `editedText`, `approved`.
- **`markers`** (AI highlight pin track — separate from open remarks):
  - `kind`: `quote` (金句) | `question` (问题提出) | `highlight` (高光) | `chapter` (章节) | `issue` (待核查) | `other`
  - `label`, optional `summary`, `timeMs`, optional `frame`, optional `xPct`/`yPct` (0–100 frame coordinates), `createdBy` (`agent` | `user`).
- **Import commands:**
  - Single or multiple plain videos (auto-probes metadata via `ffprobe` when available):
    ```bash
    ars add-video path/to/video.mp4 --title "Lesson 1" --subtitles path/to/subs.srt --fps 24
    ars add-video path/to/video.mp4 --data path/to/video-data.json
    ```
  - Multi-video manifest (atomic batch upsert; resolves relative `path` against manifest directory):
    ```bash
    ars import-videos path/to/manifest.json
    ```
- **Verify in the local workbench:**
  ```bash
  ars serve
  ```
  Open the printed workbench URL (default `http://localhost:4321`), switch to the Video tab, and verify playback, dual-track timeline markers, and synchronized transcript segments.

### Step B — Pulling Video Frame & Transcript Feedback

Run:
```bash
ars pull --status open --format md
```
For video targets, `ars pull` returns:
- **Target Video File**: local `absPath` of the registered video.
- **Frame annotations (`video-point`, `video-region`)**: exact timestamp (`MM:SS.mmm`), frame `#N`, percentage & pixel coordinates (`videoWidth x videoHeight`), matched `segmentId` / `subtitleExcerpt`, AND **auto-captured frame snapshot images (`abs_path`)** under `Attachments` — always inspect every snapshot `abs_path` with `read_file` before editing.
- **Transcript remarks (`video-transcript`)**: `segmentId`, `startMs`–`endMs` range, `originalText`, `editedText` (if edited), and `selectedText`.
- **`Transcript Edits` (`transcriptDiffs` in `--format json`)**: all unapproved inline subtitle edits made by reviewers in the transcript track, formatted as `- Original:` / `+ Edited:` diffs with timestamps and frame numbers.

### Step C — Resolving with Concise Fix Explanation

After updating the video render, audio/TTS patch, subtitle script, or visual overlay and verifying the fix:
```bash
ars resolve <seq_no...> --note "<what was changed in video/audio/script and how verified>"
```
This marks the remark `resolved` and stores `agent_reply` so the workbench displays **「Agent 已改好」** alongside your concise explanation.

---

## Audio Annotation Workflow

### Step A — Importing 1 or More Audio Files for Review

Prepare an `AudioImportManifest` JSON file (or register local audio files directly with `.srt`/`.vtt`/`.json` transcripts) without copying audio files into `.ars/`:

```json
{
  "version": 1,
  "audios": [
    {
      "path": "output/episode-01.mp3",
      "title": "第 1 期：播客开场",
      "durationMs": 184250,
      "sampleRate": 48000,
      "channels": 2,
      "bitrate": 192000,
      "segments": [
        {
          "seqNo": 1,
          "startMs": 1200,
          "endMs": 4800,
          "speaker": "主播",
          "originalText": "欢迎收听本期节目。"
        }
      ],
      "markers": [
        {
          "kind": "quote",
          "label": "核心观点",
          "summary": "开场金句，适合做切片",
          "timeMs": 2450,
          "createdBy": "agent"
        }
      ]
    }
  ]
}
```

- **`audios`** array items: `path` (required), plus optional `title`, `durationMs`, `sampleRate`, `channels`, `bitrate`, `segments`, and `markers`.
- **Supported extensions**: `.mp3`, `.wav`, `.m4a`, `.aac`, `.ogg`, `.flac`, `.opus`, `.webm` (auto-probes `durationMs`, `sampleRate`, `channels`, `bitrate` via `ffprobe` when available and not supplied).
- **Import commands:**
  - Single or multiple audio files:
    ```bash
    ars add-audio path/to/episode.mp3 --title "Episode 1" --subtitles path/to/transcript.srt
    ars add-audio path/to/episode.mp3 --data path/to/audio-data.json
    ```
  - Multi-audio manifest (atomic batch upsert; resolves relative `path` against manifest directory):
    ```bash
    ars import-audios path/to/audio-manifest.json
    ```
- **Verify in the local workbench:**
  ```bash
  ars serve
  ```
  Open the printed workbench URL (default `http://localhost:4321`), switch to the Audio tab (音频列表), and verify waveform playback, AI highlight pins, and synchronized transcript segments.

### Step B — Pulling Audio Waveform & Transcript Feedback

Run:
```bash
ars pull --status open --format md
```
For audio targets, `ars pull` returns:
- **Target Audio File**: local `absPath` of the registered audio file.
- **Waveform point remarks (`audio-point`)**: exact timestamp (`MM:SS.mmm`), plus optional matched `segmentId` and `subtitleExcerpt`.
- **Waveform region remarks (`audio-region`)**: exact range (`startMs ~ endMs` formatted as `MM:SS.mmm` – `MM:SS.mmm` with duration), plus optional matched `segmentId` and `subtitleExcerpt`.
- **Transcript remarks (`audio-transcript`)**: `segmentId`, `startMs`–`endMs` range, `originalText`, `editedText` (if edited), and `selectedText`.
- **`Transcript Edits` (`transcriptDiffs` in `--format json`)**: exported at the target scope whenever unapproved edited segments exist (even if all remarks are already resolved or there are zero open remarks), formatted as `- Original:` / `+ Edited:` diffs with timestamps.

### Step C — Resolving Audio Remarks with Concise Fix Explanation

After re-synthesizing TTS, adjusting audio timing/EQ/mix, or updating the transcript and verifying the output:
```bash
ars resolve <seq_no...> --note "<what was changed in audio/TTS/transcript and how verified>"
```
This marks the remark `resolved` and stores `agent_reply` so the workbench displays **「Agent 已改好」** alongside your concise explanation.

---

## Quick Command Reference

| Command | Purpose |
| --- | --- |
| `ars list [--status open\|in_progress\|resolved\|dismissed\|all]` | Compact overview table of remarks |
| `ars pull [--status open] [--format md\|json] [--ids 1,2] [--target <id>]` | Batch-export remarks, anchors, snapshot `abs_path`, and unapproved video/audio `Transcript Edits` |
| `ars resolve <seq_no...> --note "<summary>"` | Mark remarks `resolved` and record `agent_reply` |
| `ars status <seq_no> <status> [--note "<text>"]` | Update a remark's status (`open`, `in_progress`, `resolved`, `dismissed`) |
| `ars add-image <path...> [--title <title>]` | Register local design/mockup images as annotatable targets |
| `ars add-video <path...> [--title <t>] [--data <json>] [--subtitles <srt\|vtt\|json>] [--fps <n>]` | Register local video(s) with optional metadata, subtitles, and AI markers |
| `ars import-videos <manifest.json>` | Atomically import one or more videos, segments, and markers from a JSON manifest |
| `ars add-audio <path...> [--title <t>] [--data <json>] [--subtitles <srt\|vtt\|json>]` | Register local audio file(s) with optional metadata, transcripts, and AI markers |
| `ars import-audios <manifest.json>` | Atomically import one or more audio files, segments, and markers from a JSON manifest |
| `ars serve [--target <url>] [--port 4321] [--proxy-port 4322]` | Start the local ARS workbench UI and API |
| `ars guide` | Print machine-friendly CLI & schema quick reference |

## Statuses, Categories & Severities

- **Statuses**: `open` | `in_progress` | `resolved` | `dismissed`
- **Categories**: `layout` | `visual` | `copy` | `motion` | `interaction` | `bug` | `other`
- **Severities**: `blocker` | `normal` | `nit`
