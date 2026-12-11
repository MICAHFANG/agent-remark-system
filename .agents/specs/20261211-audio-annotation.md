# ARS 单独音频审阅与标注能力（Audio Annotation V1）需求验收契约

## 1. 目标与核心闭环
- 为 ARS 新增第四类审阅目标 `audio`（与 `web`、`image`、`video` 并列），支持单/多条音频导入（含同步字幕与 AI 高光图钉）、SQLite 存储、真实波形画布打点与区间框选（支持区间循环试听）、逐句文稿行内编辑/批注/批准、提示词汇总回传 Agent 及「Agent 已改好」回执闭环。

## 2. 数据模型与 SQLite 存储（`@ars/core`）
- `TargetKind` 扩展为 `'web' | 'image' | 'video' | 'audio'`；`AudioTargetMeta` 记录 `absPath`、`durationMs`、`sampleRate`、`channels`、`bitrate`、`mimeType`、`sizeBytes`、`sourceManifestPath?`。
- `AnchorSchema` 扩展 3 个音频变体：
  - `audio-point`：`{ kind: 'audio-point', timeMs, segmentId?, subtitleExcerpt? }`（`anchorType: 'point'`）
  - `audio-region`：`{ kind: 'audio-region', startMs, endMs, segmentId?, subtitleExcerpt? }`（`anchorType: 'region'`）
  - `audio-transcript`：`{ kind: 'audio-transcript', segmentId, startMs, endMs, originalText, editedText?, selectedText? }`（`anchorType: 'transcript'`）
- 复用既有 `video_segments` / `video_markers` 表（与 `targets(id)` 级联外键）及事务内三段原位合并幂等逻辑（重复导入严禁清空人工改字、批准态与用户图钉），不重复建表；`exporter` / `ars pull` 完整输出音频路径、时间点/区间、文稿原文与未批准改字 Diff。

## 3. CLI 与 Agent Skill（`@ars/cli` + `skills/ars/SKILL.md`）
- 新增 `ars add-audio <audioPaths...> [--title <t>] [--data <jsonPath>] [--subtitles <srt|vtt|json>]` 与 `ars import-audios <manifest.json>`（支持 `.mp3`/`.wav`/`.m4a`/`.aac`/`.ogg`/`.flac`/`.opus`/`.webm`，零拷贝路径引用，安全 `ffprobe` 探测并优雅降级）。
- 同步更新 `ars pull`、`ars guide` 与 `skills/ars/SKILL.md`（补充音频导入 JSON Schema、高光图钉与文稿批注回写工作流）。

## 4. 本地服务端（`@ars/server`）
- 新增 `GET/HEAD /api/targets/:id/audio`（复用安全流式响应逻辑，仅限已注册 `audio` target 的真实路径，完整支持 HTTP `206 Partial Content` / `416`）。
- 新增 `POST /api/targets/audio` 与 `GET /api/targets/:id/audio-data`；现有 segments（改字/批准/全批）与 markers（增删）接口同时支持 `video` 与 `audio` 目标；`/api/export` 自动包含音频未批准文稿 Diff。

## 5. 可视化工作台 UI（`@ars/web`）
- **严格复用既有组件**：
  - 扩展 `TopCommandBar`：新增独立「音频列表」下拉 Tab（与「设计图列表」「视频列表」并列，带数量角标、切换与删除，窄屏无溢出）；音频模式下工具提示切换为 `波形打点 C` / `框选区间 R`。
  - 直接复用 `VideoTranscriptPanel` + `TranscriptSegmentCard`（通过 props 适配 `audio-transcript` 且无帧号时隐藏 `F#`）、`RemarksSidebar`、`RemarkDetailCard`、`Badge`、`ToastStack` 及 `composer-utils.ts`（就近弹出、`c`/`p` 快捷指令、图文合一输入）。
- **新增 `AudioReviewStage`（舞台内上下分栏）**：
  - 上方：全宽真实音频波形画布（Web Audio API 解码绘制高分屏波形 + 解码失败降级占位波形）+ 紧凑播控条（播放/暂停 `Space`、`-5s`/`+5s`、倍速 `0.75x–2x`、音量/静音、`DotGothic16` 时间码与采样率读数、区间循环试听开关）+ AI 高光图钉轨（悬停预览、点击跳转、一键转批注）与用户批注轨；支持点选 `C` 打 `audio-point`、拖拽 `R` 框选 `audio-region`（含区间循环试听）。
  - 下方：大视野同步滚动文字稿轨（行内改字 Diff、逐句批注、逐句批准/一键全批、筛选与进度条）。
  - 最右侧：复用 `RemarksSidebar`，点击音频批注自动切换目标并精准跳至对应时刻/区间（高亮波形与字幕行），完整呈现「Agent 已改好」回执。
- **四态完备**：空态（无音频时展示 `ars add-audio` / `ars import-audios` CLI 引导）、加载态、错误态（加载/解码失败提示与重试）、正常态。
