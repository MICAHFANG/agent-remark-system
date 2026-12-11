# 系统技术约定与复用模式（System Patterns）

## 1. 5-Package 分层与共享契约（`@ars/core/types`）
- **单向依赖拓扑**：`@ars/core/types`（零 Node/SQLite 依赖，仅含 `zod`）为全仓唯一类型与 Schema 真相源；`@ars/server`、`@ars/overlay`、`@ars/web` 均直接消费 `@ars/core/types`（`packages/core/src/types.ts`），禁止在各端重复定义状态枚举、锚点联合类型或 REST DTO。
- **核心契约**：
  - 6 变体可辨识联合锚点 `AnchorSchema`（`web-element` / `web-region` / `web-page` / `image-point` / `image-region` / `image-page`），由 `deriveAnchorType` 自动推导数据库 `anchor_type`。
  - 状态机 `RemarkStatusSchema`（`open` / `in_progress` / `resolved` / `dismissed`）与合法流转表 `ALLOWED_STATUS_TRANSITIONS` / `canTransitionRemarkStatus`。
  - `@ars/cli` -> `@ars/server` 解耦契约：`StartArsServerOptions`、`RunningArsServer`、`ArsServerModule`。
- **SQLite 存储约定**（`packages/core/src/db.ts`, `repository.ts`）：每项目独立 `.ars/ars.db`（WAL + `foreign_keys=ON` + `busy_timeout=5000`），`createRemark` 在 `BEGIN IMMEDIATE` 事务内原子递增 `seqNo`，`listRemarks` 采用 3 次批量查询水合附件（禁止 N+1）。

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

## 5. UI 组件与前端请求约定（`@ars/web`）
- **基础组件库**（`packages/web/src/components/ui/`）：复用 `Badge`（`variant`, `size`, `icon`, `dot`）、`Modal`（`size`, `footer`）、`ImageUploader`（`size?: 'sm' | 'md'`, `maxFiles`）、`ToastStack`；新增弹窗/徽章/上传器必须优先扩展现有组件 Props。
- **请求封装与错误处理**：所有工作台 API 调用统一收口至 `packages/web/src/lib/api.ts`，禁止在组件内裸写 `fetch`；所有枚举文案与配色收口至 `packages/web/src/lib/labels.ts`。
