# 模块依赖拓扑与核心枢纽图谱（自动生成）

## 1. 顶层模块依赖图（Top 6 跨模块引用边）

```mermaid
flowchart LR
  M1["packages/web/src/components"] -->|10| M2["packages/web/src/lib"]
  M3["packages/web/src"] -->|8| M1["packages/web/src/components"]
  M1["packages/web/src/components"] -->|8| M4["packages/web/src/types"]
  M2["packages/web/src/lib"] -->|2| M4["packages/web/src/types"]
  M3["packages/web/src"] -->|1| M2["packages/web/src/lib"]
  M3["packages/web/src"] -->|1| M4["packages/web/src/types"]
```

## 2. 目录模块规模速览

| 模块目录 | 源码文件数 | 组件数 | Hooks 数 |
| :--- | :---: | :---: | :---: |
| `packages/web/src/components` | 12 | 12 | 0 |
| `packages/core/src` | 9 | 0 | 0 |
| `packages/overlay/src` | 8 | 0 | 0 |
| `packages/server/src` | 5 | 0 | 0 |
| `packages/web/src/lib` | 3 | 0 | 0 |
| `packages/cli/src` | 2 | 0 | 0 |
| `packages/web/src` | 2 | 1 | 0 |
| `packages/overlay` | 1 | 0 | 0 |
| `packages/web/src/types` | 1 | 0 | 0 |
| `packages/web` | 1 | 0 | 0 |

## 3. 核心底座枢纽（Top Fan-In 被依赖最多的文件，修改需警惕爆炸半径）

| 被依赖文件 | 被引用次数 | 示例调用方（前 3 个） |
| :--- | :---: | :--- |
| `packages/web/src/types/workbench.ts` | 11 | `packages/web/src/App.tsx`, `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/LightboxModal.tsx` … |
| `packages/core/src/types.ts` | 7 | `packages/core/src/attachments.ts`, `packages/core/src/db.ts`, `packages/core/src/exporter.ts` … |
| `packages/web/src/lib/labels.ts` | 5 | `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/RemarkDetailCard.tsx`, `packages/web/src/components/RemarksSidebar.tsx` … |
| `packages/core/src/errors.ts` | 4 | `packages/core/src/attachments.ts`, `packages/core/src/index.ts`, `packages/core/src/repository.ts` … |
| `packages/overlay/src/types.ts` | 4 | `packages/overlay/src/anchor.ts`, `packages/overlay/src/api.ts`, `packages/overlay/src/overlay-app.ts` … |
| `packages/web/src/components/ui/Badge.tsx` | 4 | `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/RemarkDetailCard.tsx`, `packages/web/src/components/TopCommandBar.tsx` … |
| `packages/core/src/schema.ts` | 3 | `packages/core/src/db.ts`, `packages/core/src/index.ts`, `packages/core/src/repository.ts` |
| `packages/core/src/db.ts` | 3 | `packages/core/src/index.ts`, `packages/core/src/repository.ts`, `packages/core/src/workspace.ts` |
| `packages/web/src/lib/api.ts` | 3 | `packages/web/src/App.tsx`, `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/RemarkDetailCard.tsx` |
| `packages/web/src/components/ui/Modal.tsx` | 3 | `packages/web/src/components/EmbedScriptModal.tsx`, `packages/web/src/components/LightboxModal.tsx`, `packages/web/src/components/UploadImageTargetModal.tsx` |
| `packages/web/src/lib/files.ts` | 3 | `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/UploadImageTargetModal.tsx`, `packages/web/src/components/ui/ImageUploader.tsx` |
| `packages/core/src/attachments.ts` | 2 | `packages/core/src/index.ts`, `packages/core/src/repository.ts` |
| `packages/core/src/repository.ts` | 2 | `packages/core/src/index.ts`, `packages/core/src/workspace.ts` |
| `packages/core/src/workspace.ts` | 2 | `packages/core/src/index.ts`, `packages/core/src/repository.ts` |
| `packages/overlay/src/selector.ts` | 2 | `packages/overlay/src/anchor.ts`, `packages/overlay/src/overlay-app.ts` |
| `packages/server/src/proxy.ts` | 2 | `packages/server/src/app.ts`, `packages/server/src/index.ts` |
| `packages/cli/src/cli.ts` | 1 | `packages/cli/src/bin.ts` |
| `packages/core/src/exporter.ts` | 1 | `packages/core/src/index.ts` |
| `packages/overlay/src/overlay-app.ts` | 1 | `packages/overlay/src/index.ts` |
| `packages/overlay/src/anchor.ts` | 1 | `packages/overlay/src/overlay-app.ts` |
| `packages/overlay/src/api.ts` | 1 | `packages/overlay/src/overlay-app.ts` |
| `packages/overlay/src/route.ts` | 1 | `packages/overlay/src/overlay-app.ts` |
| `packages/overlay/src/styles.ts` | 1 | `packages/overlay/src/overlay-app.ts` |
| `packages/server/src/static.ts` | 1 | `packages/server/src/app.ts` |
| `packages/server/src/uploads.ts` | 1 | `packages/server/src/app.ts` |
