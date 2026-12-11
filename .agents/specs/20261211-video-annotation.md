# ARS 视频审阅与标注能力（Video Annotation V1）需求验收契约

## 1. 目标与测试验收基准
- 为 ARS 扩展第三类审阅目标 `video`（与 `web`、`image` 并列），覆盖：Agent 单/多条视频导入（含帧对应字幕与 AI 高光图钉）、SQLite 存储、视频画面打点/框选 + 自动截帧快照、逐句文稿行内编辑/批注/批准、提示词汇总回传 Agent 及修改回执闭环。
- 端到端实测素材：本地多段课程成片样本（如 `lesson-01.mp4`、`lesson-02.mp4`、`lesson-03.mp4` 及其对应字幕与标记清单）。

## 2. 数据模型与 SQLite 存储（`@ars/core`）
- `TargetKind` 扩展为 `'web' | 'image' | 'video'`；`VideoTargetMeta` 记录 `absPath`、`durationMs`、`fps`、`width`、`height`、`mimeType`、`sizeBytes`、`sourceManifestPath?`。
- SQLite `schemaVersion` 升级至 `2`（兼容旧库自动无损迁移），新增两张表（外键级联删除 + 索引）：
  - `video_segments`：`id`, `targetId`, `seqNo`, `startMs`, `endMs`, `startFrame?`, `endFrame?`, `speaker?`, `originalText`, `editedText?`, `approved` (0/1), `updatedAt`。
  - `video_markers`（独立高光图钉层，不计入 `open` 待修计数）：`id`, `targetId`, `kind` (`quote|question|highlight|issue|chapter|other`), `label`, `summary?`, `timeMs`, `frame?`, `xPct?`, `yPct?`, `createdBy` (`agent|user`), `createdAt`。
- `AnchorSchema` 扩展 3 个视频变体：`video-point`（`timeMs`, `frame?`, `xPct`, `yPct`, `videoWidth`, `videoHeight`, `segmentId?`, `subtitleExcerpt?`）、`video-region`（含 `wPct`, `hPct`）、`video-transcript`（`segmentId`, `startMs`, `endMs`, `originalText`, `editedText?`, `selectedText?`）。
- 复用既有 `remarks` 状态机与 `agent_reply` 回执；`ars pull` / `exporter` 输出视频路径、时间戳/帧号、画面坐标、字幕原文/修改 diff、截帧快照 `abs_path`，以及「已行内编辑但未批准的字幕修改汇总」。

## 3. CLI 与 Agent Skill（`@ars/cli` + `skills/ars/SKILL.md`）
- 新增 `ars add-video <videoPaths...> [--title <t>] [--data <jsonPath>] [--subtitles <srt|vtt|json>] [--fps <n>]` 与 `ars import-videos <manifest.json>`（支持单/多视频及其字幕段、高光图钉一次幂等入库，不拷贝大视频文件）。
- 更新 `skills/ars/SKILL.md` 与 `ars guide`：完整定义视频数据导入 JSON 格式、frame-subtitle 提取与高光图钉标注规范、多视频导入指令，以及拉取视频画面/文稿批注与 `ars resolve --note` 回写闭环。

## 4. 本地服务端（`@ars/server`）
- `GET /api/targets/:id/video`：流式提供本地视频，完整支持 `HTTP 206 Partial Content`（`Range` 拖拽寻址）与路径安全校验（仅允许已注册 `video` target 的实路径）。
- 新增视频工作台 API：`POST /api/targets/video`（注册/导入视频及 segments/markers）、`GET /api/targets/:id/video-data`（单次返回 segments + markers + 审校统计）、`PATCH /api/targets/:id/segments/:segmentId`（改字/撤销/批准）、`POST /api/targets/:id/segments/approve-all`、`POST/DELETE /api/targets/:id/markers`；扩展 `/api/export` 附带未批准文稿 diff。

## 5. 可视化工作台 UI（`@ars/web`）
- **严格复用与对齐**：扩展 `TopCommandBar`（新增「视频列表」下拉与数量角标，复用现有分段切换与暗色制图台体系）；复用 `RemarksSidebar`、`RemarkDetailCard`、`Badge`、`Modal`、`ToastStack` 及现有就近弹出批注框 / `c`·`p` 快捷指令 / 图文合一输入习惯。
- **新增 `VideoReviewStage`（舞台内左右分栏）**：
  - 左侧：视频播放画布（点选打点 `video-point` / 拖拽框选 `video-region`，开始标注自动暂停，提交时自动截取当前帧 PNG 作为 `snapshot` 附件随批注原子落库；画布叠加当前时刻附近的批注钉标与带坐标 AI 高光图钉）+ 底部紧凑控制条与双轨时间轴（播放/暂停、逐帧步进、倍速、`MM:SS.mmm / F#` 读数；独立渲染 AI 高光图钉与用户批注钉标，支持悬停预览、点击跳转与高光图钉一键「转为批注」）。
  - 中间：同步滚动文字稿轨（跟随播放高亮当前句、点击时间戳跳播；每句支持行内直接编辑显示原稿/改后 diff、一键附加文稿批注、点击「批准」打勾；顶部展示 `已批准 X/Y` 进度与「全部 / 未批准 / 已修改」筛选）。
  - 最右侧：复用 `RemarksSidebar`，点击任一视频画面或文稿批注自动切换视频并精准跳帧高亮；清晰展示「Agent 已改好」状态与简短修改说明。
- **四态完备**：空态（无视频时展示 `ars add-video` 引导）、加载态（视频与字幕加载指示）、错误态（视频文件不可读/加载失败提示）、正常态（多视频切换与实时刷新）。
