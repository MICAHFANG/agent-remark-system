# 项目架构与知识图谱总索引（Wiki Index）

> 本目录由 **Swarm Forge** 维护：`_generated/` 为 AST 脚本确定性提取，其余文档为迭代过程中持续增量编译的语义词条。

## 1. 结构与复用必查索引
- [组件变体与 Hooks 清单](./_generated/COMPONENT_INDEX.md) — **新建任何组件/Hook 前必查**
- [模块依赖图谱与爆炸半径](./_generated/MODULE_GRAPH.md) — **跨模块改动与定位实现必查**
- [交互式可视化架构看板](./_generated/graph-viewer.html) — **面向人类：浏览器直接打开查看 L1 模块拓扑 / L2 爆炸半径 / L3 组件变体库**
- [系统技术约定与设计模式](./SYSTEM_PATTERNS.md) — 5-Package 架构、`@ars/core/types` 契约、代理/Shadow DOM、`postMessage` 桥接与本地安全守卫
- [高频踩坑与错题本](./PITFALLS.md) — **编码与 Review 前必读，防止重犯历史扣分项**

## 2. 5-Package Monorepo 架构速览

| Package | 路径 | 核心职责与入口 |
| :--- | :--- | :--- |
| **`@ars/core`** | `packages/core/` | 零依赖浏览器安全契约 `@ars/core/types`（`src/types.ts`，`SCHEMA_VERSION = 2`，`TargetKind` 含 `'audio'`，12 变体 `AnchorSchema`）、Drizzle SQLite Schema（`src/schema.ts`，共享 `video_segments` / `video_markers`）、WAL 数据库与 v1→v2 无损升级（`src/db.ts`, `src/workspace.ts`）、零 N+1 仓储与共享 `upsertMediaTarget` 幂等音视频合并（`src/repository.ts`）、SRT/VTT 字幕解析（`src/video-subtitles.ts`）、附件路径安全存储（`src/attachments.ts`）、MD/JSON 导出与混合音视频 `Transcript Edits` 差异（`src/exporter.ts`）。 |
| **`@ars/cli`** | `packages/cli/` | `ars` 命令行入口（`src/bin.ts`, `src/cli.ts`）：`init`, `serve`, `add-image`, `add-video`, `import-videos`, `add-audio`, `import-audios`（`src/video.ts`, `src/audio.ts` 复用共享 `src/media.ts` `ffprobe` 与 Zod 校验）, `list`, `pull`（含音视频 `Transcript Edits`）, `resolve`, `status`, `guide`, `skill install`；内置 `skills/ars/SKILL.md`。 |
| **`@ars/server`** | `packages/server/` | Hono 本地工作台与 API 服务（`src/app.ts`, `src/index.ts`，默认 `:4321`）、独立端口反向代理（`src/proxy.ts`，默认 `:4322`）、静态资源与安全上传（`src/static.ts`, `src/uploads.ts`）、共享 HTTP 206 Range 音视频流式分发（`src/media.ts`, `src/video.ts`）。 |
| **`@ars/overlay`** | `packages/overlay/` | 注入目标页面的 Shadow DOM 隔离批注浮层（`src/overlay-app.ts`），打包为单文件 `dist/overlay.global.js`，提供元素点选/区域框选/SPA 路由监听/`⌘V` 贴图与原子提交（`src/api.ts`, `src/anchor.ts`, `src/selector.ts`）。 |
| **`@ars/web`** | `packages/web/` | Vite + React 19 + Tailwind CSS v4 可视化工作台（`src/App.tsx`），包含 Web 预览联动舞台（`WebStage.tsx`）、图片百分比坐标画布（`ImageCanvasStage.tsx`）、共享媒体原语（`components/media/`）、视频审阅工作台（`components/video/VideoReviewStage.tsx`）、音频波形审阅工作台（`components/audio/AudioReviewStage.tsx` 及其波形/播放 Hooks，复用 `VideoTranscriptPanel(targetKind='audio')`）、批注侧边栏与验收流（`RemarksSidebar.tsx`, `RemarkDetailCard.tsx`）。 |

## 3. 业务域词条（Domains）
_随着功能迭代在 `./domains/` 下按模块沉淀，原位更新当前设计，不记流水账。_
