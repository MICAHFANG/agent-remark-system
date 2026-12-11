# 系统技术约定与复用模式（System Patterns）

## 1. 5-Package 分层与共享契约（`@ars/core/types`）
- **单向依赖拓扑**：`@ars/core/types`（零 Node/SQLite 依赖，仅含 `zod`）为全仓唯一类型与 Schema 真相源；`@ars/server`、`@ars/overlay`、`@ars/web` 均直接消费 `@ars/core/types`（`packages/core/src/types.ts`），禁止在各端重复定义状态枚举、锚点联合类型或 REST DTO。
- **核心契约**：
  - `TargetKindSchema` 支持 `'web' | 'image' | 'video'`；9 变体可辨识联合锚点 `AnchorSchema`（`web-*` / `image-*` / `video-point` / `video-region` / `video-transcript`），由 `deriveAnchorType` 自动推导数据库 `anchor_type`。
  - 状态机 `RemarkStatusSchema`（`open` / `in_progress` / `resolved` / `dismissed`）与合法流转表 `ALLOWED_STATUS_TRANSITIONS` / `canTransitionRemarkStatus`。
  - `@ars/cli` -> `@ars/server` 解耦契约：`StartArsServerOptions`、`RunningArsServer`、`ArsServerModule`。
- **SQLite v2 存储与幂等合并约定**（`packages/core/src/db.ts`, `schema.ts`, `repository.ts`）：
  - 每项目独立 `.ars/ars.db`（WAL + `foreign_keys=ON` + `busy_timeout=5000`），`openArsDb` 无损升级 `schema_version` `1 -> 2` 并创建 `video_segments`（`idx_video_segments_target_seq`）与 `video_markers`（`idx_video_markers_target_time`，均带 `ON DELETE CASCADE`）。
  - `createRemark` 在 `BEGIN IMMEDIATE` 事务内原子递增 `seqNo`；`listRemarks` 采用 3 次批量查询水合附件（禁止 N+1）；`getVideoData` / `listVideoTranscriptDiffs` 走索引单次查询。
  - `upsertVideoTarget` 在 `BEGIN IMMEDIATE` 事务内执行**原位幂等合并**（3 轮匹配保留稳定 `segmentId` 及未覆盖的 `editedText`/`approved`，仅删除已移除的段落与 `createdBy='agent'` 标记，绝不删除 `createdBy='user'` 标记）。

## 2. 独立端口反向代理与 Shadow DOM 隔离
- **双端口架构**（`packages/server/src/index.ts`, `proxy.ts`）：工作台 UI + `/api/*` 运行在 `:4321`，反向代理运行在 `:4322 -> targetUrl`。
- **HTML 注入与响应头改写**（`packages/server/src/proxy.ts`）：
  - 代理仅对 HTML 响应尾部注入 `<script src=".../overlay.js" data-ars-api="..." data-ars-embed ...>`；非 HTML 流式响应（如 SSE/长轮询）透传并清除空闲超时，WebSocket/HMR 经 `upgrade` 事件直通透传。
  - 剥离 `X-Frame-Options` 与 CSP `frame-ancestors`，并在目标 CSP 的 `script-src` / `script-src-elem` / `connect-src` 中放行本地 ARS origin；`rejectUnauthorized: false` 仅限本地开发域名（`localhost` / `127.0.0.1` / `::1` / `*.local` / `*.localhost`）。
- **浮层样式与 DOM 隔离**（`packages/overlay/src/overlay-app.ts`）：所有浮层 UI 挂载在独立 `ShadowRoot` 内，选择器生成（`selector.ts`）通过 `isOverlayElement` 严格跳过自身宿主节点。

## 3. 工作台与浮层 `postMessage` 通信桥接
- **消息标识与方向**：
  - `ars-workbench` -> `ars-overlay`：`ars:set-mode`（`element | region | off`）、`ars:toggle-pins`、`ars:focus-remark`、`ars:refresh`。
  - `ars-overlay` -> `ars-workbench`：`ars:ready`、`ars:route-change`、`ars:remarks-changed`、`ars:select-remark`。
- **来源校验**：`overlay-app.ts` 仅接受 `e.source === window.parent` 的消息并基于 `document.referrer` / 已验证父消息锁定 `workbenchOrigin`；`packages/web/src/App.tsx` 在接收端校验 `data.source === 'ars-overlay'` 并联动更新路由与选中态。

## 4. 本地守护进程安全守卫（Local-Only API Guard）
- **`/api/*` 统一中间件**（`packages/server/src/app.ts`）：
  - **DNS Rebinding 防护**：校验 `Host` 必须为 `localhost` / `127.0.0.1` / `[::1]`（含可选端口），否则返回 `403 SECURITY_ERROR`。
  - **CSRF 防护**：非 `GET`/`HEAD`/`OPTIONS` 请求若携带 `Origin` 且非本地合法 Origin，返回 `403 SECURITY_ERROR`。
  - **Content-Type 强制**：`POST`/`PUT`/`PATCH` 必须为 `application/json` 或 `multipart/form-data`（`readJsonBody` 严格要求 `application/json`），否则返回 `415 UNSUPPORTED_MEDIA_TYPE`。
  - **体积与路径 Containment**：`bodyLimit` 限制 `35 MiB`（`413`）；附件与目标图片读取均通过 `resolveSafeAttachmentPath` / `fs.realpathSync`（`packages/server/src/uploads.ts`）防止路径穿越与符号链接逃逸。
  - **视频 HTTP 206 Range 流式 Containment**（`packages/server/src/video.ts`）：`GET`/`HEAD /api/targets/:id/video` 仅通过 `resolveRegisteredTargetVideoFile` 解析 SQLite 中已注册 `kind='video'` 目标的 `meta.absPath`（`realpathSync` + `stat.isFile()`，绝不信任查询参数路径），支持 `200 OK`、`206 Partial Content`、`416 Range Not Satisfiable`（`Content-Range: bytes */total`）及 `Accept-Ranges: bytes` / `X-Content-Type-Options: nosniff`。

## 5. UI 组件与前端请求约定（`@ars/web`）
- **基础组件库**（`packages/web/src/components/ui/`）：复用 `Badge`（`variant`, `size`, `icon`, `dot`）、`Modal`（`size`, `footer`）、`ImageUploader`（`size?: 'sm' | 'md'`, `maxFiles`）、`ToastStack`；新增弹窗/徽章/上传器必须优先扩展现有组件 Props。
- **视频审阅模块化舞台**（`packages/web/src/components/video/`）：`VideoReviewStage` 负责容器编排，`useVideoPlayback` / `useVideoData`（含请求竞态防护）管理状态，`VideoFrameOverlay` + `VideoFrameComposer` 处理 `object-contain` 坐标映射与离屏 `<canvas>` 抽帧原子提交，`VideoTimeline` 提供帧级步进与高光/批注双轨，`VideoTranscriptPanel` + `TranscriptSegmentCard` 提供行内改字对比与段落批注，`VideoEmptyState` 引导 `ars add-video` / `ars import-videos`。
- **请求封装与错误处理**：所有工作台 API 调用统一收口至 `packages/web/src/lib/api.ts`，禁止在组件内裸写 `fetch`；所有枚举文案（含 `VIDEO_MARKER_META`）与配色收口至 `packages/web/src/lib/labels.ts`。

## 6. CLI 视频入库与导出约定（`@ars/cli`）
- **本地索引不拷贝**：`ars add-video` / `ars import-videos`（`packages/cli/src/video.ts`, `cli.ts`）校验扩展名与 `VideoImportManifestSchema`，可选调用 `ffprobe` 提取元数据（失败自动降级），仅将 `absPath` 写入 SQLite。
- **导出差异**：`ars pull` 与 `GET /api/export` 均通过 `listVideoTranscriptDiffs({ includeApproved: false })` 附加未批准的 `## Transcript Edits`（`- Original` / `+ Edited`）。
