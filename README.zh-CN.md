# ARS — AgentRemarkSystem

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933.svg)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-workspace-F69220.svg)](https://pnpm.io/)
[![SQLite](https://img.shields.io/badge/SQLite-WAL-003B57.svg)](https://www.sqlite.org/)

[English](./README.md) | **简体中文**

**ARS（AgentRemarkSystem）** 是一款本地优先、零侵入的可视化、视频与音频审阅批注系统，专为「人类评审 + AI Coding Agent」协作闭环打造。

无需再在对话框里费力用文字描述“左上角第二个卡片间距怪怪的”或反复手动截图——评审者可以直接在暗色制图台界面里对 **实时 Web 页面**、**静态图片/设计稿**、**本地视频** 和 **独立音频与波形** 进行点选、框选、贴图与逐句改字。所有批注均以结构化形式保存在当前项目的 `.ars/ars.db`（SQLite WAL）中，AI Agent 通过一条 `ars pull` 即可一把拉取完整锚点、波形时间点/区间、参考图路径、自动截取的视频帧快照与未批准文稿 Diff，修复后执行 `ars resolve --note` 回写修改说明，供人类在工作台验收或重新打开。

---

## 核心优势

- **Web 零侵入接入**：内置独立端口本地反向代理（默认 `:4322 -> targetUrl`），自动向本地开发服务器（Next.js、Vite、Astro 等）的 HTML 响应注入 Shadow DOM 隔离的批注浮层，并透传 WebSocket/HMR，无需改动目标项目代码（同时保留 1 行 `<script>` 兜底嵌入方案）。
- **四类产物统一审阅闭环**：Web 页面、静态设计图、本地视频与独立音频共用同一套 SQLite Schema、批注状态机与 Agent CLI 闭环。
- **原生面向 AI Coding Agent**：`ars pull --status open --format md` 一次导出结构化 Markdown/JSON（含 CSS 选择器、坐标、帧号、波形区间、本地附件 `abs_path` 与文稿修改 Diff），Agent 可直接用 `read_file` 看图定位源码，修完后回写 `agent_reply` 在工作台呈现「Agent 已改好」回执。
- **每项目数据隔离 & 零拷贝媒体索引**：每个项目根目录独立维护 `.ars/ars.db` 与 `.ars/attachments/`，`ars init` 自动写入 `.gitignore`；大体积本地视频与音频仅记录路径并通过 HTTP `206 Partial Content` 流式播放，不拷贝冗余文件。
- **本地守护进程安全防线**：`/api/*` 内置 DNS Rebinding（`Host`）、CSRF（`Origin`）、严格 `Content-Type`、`35 MiB` 请求体上限及 `realpathSync` 路径 containment 校验。

---

## 系统架构与闭环流程

```mermaid
flowchart LR
  H["人类评审者"] -->|"点选 / 框选 / 波形 / 改字批注"| WB["ARS 工作台 (:4321)<br/>+ 反向代理 (:4322)<br/>+ Shadow DOM 浮层"]
  WB <-->|"REST API + HTTP 206 音视频流"| SRV["@ars/server (Hono)"]
  SRV <-->|"SQLite WAL + 附件存储"| DB[(".ars/ars.db<br/>.ars/attachments/")]
  DB <-->|"ars pull / ars resolve"| CLI["@ars/cli (ars) + SKILL.md"]
  CLI <-->|"读快照图 & 执行修复"| AG["AI Coding Agent"]
```

---

## 主要功能

### 1. 实时 Web 页面批注
- **独立反向代理注入**：自动剥离 `X-Frame-Options` 与 CSP `frame-ancestors`，放行本地浮层脚本与 API Origin，透传 WebSocket/HMR 热更新。
- **Shadow DOM 样式隔离**：批注浮层完全挂载于独立 `ShadowRoot` 内，不受宿主样式污染，选择器生成器自动过滤自身节点。
- **精准锚点与 SPA 路由追踪**：自动捕获主/备选 CSS 选择器、所属区块标题、文本摘录、元素边界框、视口尺寸、滚动偏移与 SPA 路由变化。
- **制图台预览体验**：内置响应式视口预设、自定义视口尺寸、制图标尺以及工作台侧边栏与 iframe 钉标的双向联动聚焦。

### 2. 图片与设计稿批注
- 支持通过 `ars add-image <paths...>` 注册本地图片，或在工作台直接拖入/粘贴截图。
- 画布支持缩放、平移、打点（`image-point`）与区域框选（`image-region`），按百分比坐标与原始像素分辨率双记录，避免窗口缩放错位。

### 3. 视频与逐句文稿审阅
- **零拷贝入库与幂等更新**：支持 `ars add-video` 单/多视频注册（兼容 `.srt`/`.vtt`/`.json` 字幕，自动调用 `ffprobe` 探测时长/帧率/分辨率）与 `ars import-videos <manifest.json>` 原子批量导入；重复导入采用事务内原位合并，保留人工改字、批准状态与用户图钉。
- **逐帧画布与自动截帧**：开始标注自动暂停，支持逐帧步进、`MM:SS.mmm / F#` 时间帧读数、画面打点/框选（`video-point` / `video-region`），提交时自动截取当前帧 PNG 作为快照附件原子落库。
- **双轨时间轴**：独立展示 AI 高光图钉轨（`quote` 金句 / `question` 问题 / `highlight` 高光 / `chapter` 章节 / `issue` 待核查 / `other`，支持一键转为批注）与用户批注轨。
- **同步滚动文稿轨**：随播放自动高亮并跟随滚动，点击时间戳跳播，支持行内直接改字并展示原文/改后 Diff、逐句批注、逐句批准与进度统计；未批准的改字会自动汇总到 `ars pull` 的 `## Transcript Edits` 区块。

### 4. 独立音频波形与逐句文稿审阅
- **零拷贝入库与幂等更新**：支持 `ars add-audio` 单/多音频注册（支持 `.mp3`/`.wav`/`.m4a`/`.aac`/`.ogg`/`.flac`/`.opus`/`.webm` 及 `.srt`/`.vtt`/`.json` 字幕，自动通过 `ffprobe` 探测时长、采样率、声道与码率）与 `ars import-audios <manifest.json>` 原子批量导入。
- **高分屏波形画布与区间循环试听**：基于 Web Audio API 解码绘制真实音频波形（解码失败自动降级），支持波形打点（`audio-point`）、拖拽框选时间区间（`audio-region`）并开启区间循环试听，配备紧凑播控条（`Space`、`-5s`/`+5s`、`0.75x–2x` 倍速、音量/静音）以及 AI 高光图钉与用户批注双轨。
- **同步滚动文稿与 Diff 导出**：复用同步文稿审校轨（行内改字对比、逐句批注、批准进度）；即使所有批注均已解决，只要存在未批准的改字，`ars pull` 仍会在 `## Transcript Edits` 中自动汇总导出。

### 5. 高效键盘与图文合一交互
- `C` — 元素/打点批注模式
- `R` — 区域框选模式
- `H` — 显示/隐藏所有钉标
- `Esc` — 退出标注模式
- `⌘+Enter` / `Ctrl+Enter` — 提交批注
- `⌘V` / `Ctrl+V` — 在批注框内直接粘贴剪贴板参考图（单条最多 6 张，与批注在单个事务内原子落库）
- 批注框快捷指令：输入 `c` 或 `/c` 快速选择分类（`layout`/`visual`/`copy`/`motion`/`interaction`/`bug`/`other`），输入 `p` 或 `/p` 快速选择优先级（`blocker`/`normal`/`nit`）

---

## 快速开始

### 环境要求
- **Node.js** `>= 20`（已在 Node 24 验证）
- **pnpm**（可通过 `corepack enable` 或 `npm i -g pnpm` 安装）
- **可选**：`ffprobe`（FFmpeg 组件），用于导入视频时自动探测时长、帧率与分辨率（未安装时自动优雅降级）

### 1. 克隆、构建并全局链接 `ars`

```bash
git clone https://github.com/MICAHFANG/agent-remark-system.git
cd agent-remark-system
pnpm install
pnpm build
pnpm --filter @ars/cli link --global
```

验证安装：

```bash
ars --version
ars guide
```

> 如不希望全局链接，可直接运行 `node /path/to/agent-remark-system/packages/cli/dist/bin.js <command>`。

### 2. 安装内置 Agent Skill（推荐）

将内置的 [`skills/ars/SKILL.md`](./skills/ars/SKILL.md) 安装到本机 Agent 技能目录，让 AI Coding Agent 自动掌握拉取批注、看图定位、导入视频与回写解决说明的完整规范：

```bash
ars skill install
# 或指定自定义技能根目录：
ars skill install --dir ~/.agents/skills
```

### 3. 在目标项目中初始化并启动工作台

进入你要审阅的项目目录：

```bash
# 初始化 .ars/ars.db 并将 .ars/ 写入 .gitignore
ars init --target http://localhost:3000

# 启动工作台 UI（:4321）与反向代理（:4322 -> 目标站点）
ars serve
```

在浏览器打开 `http://localhost:4321` 即可开始可视化批注。

### 4. AI Agent 批量修复与回执闭环

让你的 AI Coding Agent 处理 ARS 待修批注（或手动执行以下命令）：

```bash
# 1. 一把拉取待处理批注、精确锚点、附件 abs_path 与未批准文稿 Diff
ars pull --status open --format md

# 2. （可选）将耗时较长的条目设为处理中
ars status 1 in_progress

# 3. 修复并自检完成后，回写简明修复说明
ars resolve 1 2 --note "已调整 Hero.tsx 卡片间距并更新 CTA 文案，已通过 typecheck 与页面预览验证。"
```

刷新工作台即可看到「Agent 已改好」状态与修复说明，可一键验收或重新打开（`reopen`）。

---

## 视频审阅工作流示例

### 注册单条视频与字幕

```bash
ars add-video path/to/lesson-01.mp4 \
  --title "第 1 课：系统概览" \
  --subtitles path/to/lesson-01.srt \
  --fps 24
```

### 通过 Manifest 批量导入多条视频与 AI 高光图钉

准备 `VideoImportManifest` JSON 文件（`path` 相对 Manifest 所在目录解析）：

```json
{
  "version": 1,
  "videos": [
    {
      "path": "output/lesson-01.mp4",
      "title": "第 1 课：核心架构",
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
          "originalText": "欢迎来到第一课。"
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

原子导入并打开工作台：

```bash
ars import-videos path/to/manifest.json
ars serve
```

---

## 音频审阅工作流示例

### 注册单条音频与文稿

```bash
ars add-audio path/to/episode-01.mp3 \
  --title "第 1 期：播客开场" \
  --subtitles path/to/episode-01.srt
```

### 通过 Manifest 批量导入多条音频与 AI 高光图钉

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

```bash
ars import-audios path/to/audio-manifest.json
ars serve
```

---

## CLI 命令速查

所有命令均会从当前目录向上递归查找最近的 `.ars/ars.db`（类似 `.git`）。

| 命令 | 说明 |
| --- | --- |
| `ars init [--target <url>] [--keep-tracked]` | 初始化 `.ars/ars.db`、`.ars/attachments/` 并默认将 `.ars/` 写入 `.gitignore` |
| `ars serve [--target <url>] [--port 4321] [--proxy-port 4322]` | 启动本地工作台 UI、REST API 与反向代理 |
| `ars add-image <paths...> [--title <title>]` | 注册本地设计图/示意图（支持 `png`/`jpg`/`webp`/`gif`/`svg`） |
| `ars add-video <paths...> [--title <t>] [--data <json>] [--subtitles <srt\|vtt\|json>] [--fps <n>]` | 注册本地视频及可选元数据、字幕与高光图钉 |
| `ars import-videos <manifest.json>` | 从 JSON 清单原子批量导入多条视频、帧字幕与 AI 高光图钉 |
| `ars add-audio <paths...> [--title <t>] [--data <json>] [--subtitles <srt\|vtt\|json>]` | 注册本地音频及可选元数据、文稿与高光图钉 |
| `ars import-audios <manifest.json>` | 从 JSON 清单原子批量导入多条音频、文稿与 AI 高光图钉 |
| `ars list [--status open\|in_progress\|resolved\|dismissed\|all] [--target <id>] [--json]` | 以紧凑表格或 JSON 查看批注概览 |
| `ars pull [--status open] [--format md\|json] [--ids 1,2] [--target <id>]` | 批量导出结构化批注、锚点、附件绝对路径与未批准视频/音频文稿 Diff |
| `ars resolve <seq_no...> --note "<修复说明>"` | 将批注标记为 `resolved` 并记录 `agent_reply` |
| `ars status <seq_no> <open\|in_progress\|resolved\|dismissed> [--note "<说明>"]` | 更新批注状态 |
| `ars guide` | 输出面向 AI Agent 的命令与字段规范速查 |
| `ars skill install [--dir <skills-root-dir>]` | 将内置 `skills/ars/SKILL.md` 安装到本机 Agent 技能目录 |

### 字段枚举
- **状态（Status）**：`open` · `in_progress` · `resolved` · `dismissed`
- **分类（Category）**：`layout` · `visual` · `copy` · `motion` · `interaction` · `bug` · `other`
- **优先级（Severity）**：`blocker` · `normal` · `nit`
- **媒体图钉类型（Marker Kind）**：`quote` · `question` · `highlight` · `chapter` · `issue` · `other`

---

## 本地安全机制

ARS 本地 HTTP 服务针对 `/api/*` 路由内置多层纵深防御：

- **DNS Rebinding 防护**：强制校验 `Host` 为本地回环地址（`localhost` / `127.0.0.1` / `[::1]`），否则返回 `403`。
- **CSRF 防护**：非安全方法（`POST`/`PUT`/`PATCH`/`DELETE`）若携带非本地 `Origin`，直接拒绝（`403`）。
- **严格 Content-Type**：写接口强制要求 `application/json` 或 `multipart/form-data`，否则返回 `415`。
- **体积限制**：单次请求体上限 `35 MiB`（超限返回 `413`）。
- **路径 Containment**：附件、目标图片与 HTTP `206` 音视频流仅通过 `fs.realpathSync` 校验 SQLite 已注册目标路径与 `.ars/attachments/`，绝不信任查询参数中的任意路径。

---

## Monorepo 目录结构

```text
agent-remark-system/
├── packages/
│   ├── core/        # @ars/core — 浏览器安全 Zod 契约 (@ars/core/types)、Drizzle SQLite WAL、仓储、字幕解析与导出器
│   ├── cli/         # @ars/cli — `ars` 命令行入口与 ffprobe 音视频清单导入
│   ├── server/      # @ars/server — Hono API、工作台静态托管、反向代理与 HTTP 206 音视频流服务
│   ├── overlay/     # @ars/overlay — Shadow DOM 隔离批注浮层（单文件产物 dist/overlay.global.js）
│   └── web/         # @ars/web — Vite + React 19 + Tailwind CSS v4 暗色制图台（Web/图片/视频/音频工作台）
├── skills/
│   └── ars/SKILL.md # 内置 Agent Skill 规范
├── LICENSE
└── pnpm-workspace.yaml
```

### 本地开发与测试

```bash
pnpm install       # 安装工作区依赖
pnpm build         # 构建全部 5 个包
pnpm typecheck     # 全仓 TypeScript 类型检查
pnpm test          # 运行 Vitest 单元测试与集成测试
```

---

## 参与贡献

欢迎提交 Issue 或 Pull Request！提交前请确保本地全量检查通过：

```bash
pnpm build && pnpm typecheck && pnpm test
```

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
