# 项目高频踩坑与错题本（Pitfalls & Guardrails）

> **写入铁律**：只记「为什么被打回（机制根因）」，严禁记「哪次被打回（日期日志）」。
> **格式**：`- **[domain/topic]** Why: <机制根因> | Rule: <禁止 X -> 必须 Y>`
> **防冲突裁剪**：同 `[domain/topic]` 主键必须整条覆写（只留最新权威说法）；超过 **20 条**触发一次全量裁剪（合并近似项、淘汰已被 TS 类型/Lint/架构锁死的条目，硬上限 **30 条**）。

- **[server/local-api-security]** Why: 本地监听的 HTTP API 若仅依赖宽松 CORS 且不校验 `Host`、`Origin` 与 `Content-Type`，浏览器对 `text/plain` 的简单 `POST` 表单/`fetch(no-cors)` 不会触发预检，任意恶意网页均可伪造写入或利用 DNS Rebinding 篡改本地配置与批注数据。 | Rule: 禁止仅靠 CORS 或放行任意 `Content-Type`/`Host`/`Origin` 解析写入请求 -> 必须在 `/api/*` 中间件统一校验 `Host` 为本地回环地址、非安全方法的 `Origin` 为本地 Origin（否则 `403`），并强制写请求携带 `application/json` 或 `multipart/form-data`（否则 `415`）。
- **[overlay/atomic-remark-create]** Why: 创建批注时若先 `POST /api/remarks` 再循环串行 `POST /attachments` 上传图片，任一附件校验失败或网络中断都会在数据库中留下孤儿批注，用户重试还会产生重复 `#seq_no` 记录。 | Rule: 禁止客户端在创建带图批注时拆分串行多请求循环 -> 必须通过单次 `POST /api/remarks` 内联提交 `attachments: [{ dataUrl, filename, kind }]`，由服务端在单个 SQLite 事务与磁盘回滚边界内原子落库。
- **[core/video-upsert-idempotency]** Why: `upsertVideoTarget` 若在 `segments`/`markers` 传入时执行全量 `DELETE` 再用随机 UUID 重插（例如重复运行 `ars import-videos` 或 `ars add-video --subtitles/--data`），会静默销毁人类评审的行内改字（`editedText`）、批准状态（`approved`）与 `createdBy='user'` 标记，并使既有 `video-transcript`/`video-point` 批注的 `segmentId` 悬空。 | Rule: 禁止在 `upsertVideoTarget` 中对既有段落与用户标记做全删重插 -> 必须在事务内按 `id` / `(startMs, endMs, originalText)` / `seqNo` 原位合并段落以保持 `id` 稳定并保留人类编辑与批准态（仅 `originalText` 变更时重置 `editedText`），且仅清理未匹配的 `createdBy='agent'` 标记。
- **[web/shared-media-components]** Why: 为 `Audio*` 直接克隆 `VideoFrameComposer`、`VideoEmptyState` 与 `useVideoData` 会导致 ~85% 代码复制粘贴（附件上传、`c/p` 菜单、竞态守卫、提交/重加载逻辑两份漂移），后续修复极易遗漏另一端。 | Rule: 禁止为新媒体类型复制整套 Composer / EmptyState / DataHook -> 必须抽离共享 `packages/web/src/components/media/` 组件与 Hook（`MediaComposerPopover`、`MediaComposerMenu`、`MediaEmptyState`、`useMediaData`），通过 `kind: 'video' | 'audio'` 与 thin slot props（如 `anchorRect`、`headerExtra`、`microBarStatus`）参数化差异。
