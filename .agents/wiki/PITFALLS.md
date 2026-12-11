# 项目高频踩坑与错题本（Pitfalls & Guardrails）

> **写入铁律**：只记「为什么被打回（机制根因）」，严禁记「哪次被打回（日期日志）」。
> **格式**：`- **[domain/topic]** Why: <机制根因> | Rule: <禁止 X -> 必须 Y>`
> **防冲突裁剪**：同 `[domain/topic]` 主键必须整条覆写（只留最新权威说法）；超过 **20 条**触发一次全量裁剪（合并近似项、淘汰已被 TS 类型/Lint/架构锁死的条目，硬上限 **30 条**）。

- **[server/local-api-security]** Why: 本地监听的 HTTP API 若仅依赖宽松 CORS 且不校验 `Host`、`Origin` 与 `Content-Type`，浏览器对 `text/plain` 的简单 `POST` 表单/`fetch(no-cors)` 不会触发预检，任意恶意网页均可伪造写入或利用 DNS Rebinding 篡改本地配置与批注数据。 | Rule: 禁止仅靠 CORS 或放行任意 `Content-Type`/`Host`/`Origin` 解析写入请求 -> 必须在 `/api/*` 中间件统一校验 `Host` 为本地回环地址、非安全方法的 `Origin` 为本地 Origin（否则 `403`），并强制写请求携带 `application/json` 或 `multipart/form-data`（否则 `415`）。
- **[overlay/atomic-remark-create]** Why: 创建批注时若先 `POST /api/remarks` 再循环串行 `POST /attachments` 上传图片，任一附件校验失败或网络中断都会在数据库中留下孤儿批注，用户重试还会产生重复 `#seq_no` 记录。 | Rule: 禁止客户端在创建带图批注时拆分串行多请求循环 -> 必须通过单次 `POST /api/remarks` 内联提交 `attachments: [{ dataUrl, filename, kind }]`，由服务端在单个 SQLite 事务与磁盘回滚边界内原子落库。
