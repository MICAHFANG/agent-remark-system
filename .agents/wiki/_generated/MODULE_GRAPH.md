# 模块依赖拓扑与核心枢纽图谱（自动生成）

## 1. 顶层模块依赖图（Top 6 跨模块引用边）

```mermaid
flowchart LR
  M1["packages/web/src/components"] -->|39| M2["packages/web/src/lib"]
  M1["packages/web/src/components"] -->|18| M3["packages/web/src/types"]
  M4["packages/web/src"] -->|11| M1["packages/web/src/components"]
  M4["packages/web/src"] -->|2| M2["packages/web/src/lib"]
  M2["packages/web/src/lib"] -->|2| M3["packages/web/src/types"]
  M4["packages/web/src"] -->|1| M3["packages/web/src/types"]
```

## 2. 目录模块规模速览

| 模块目录 | 源码文件数 | 组件数 | Hooks 数 |
| :--- | :---: | :---: | :---: |
| `packages/web/src/components` | 30 | 25 | 4 |
| `packages/core/src` | 10 | 0 | 0 |
| `packages/overlay/src` | 9 | 0 | 0 |
| `packages/server/src` | 7 | 0 | 0 |
| `packages/cli/src` | 5 | 0 | 0 |
| `packages/web/src/lib` | 4 | 0 | 0 |
| `packages/web/src` | 2 | 1 | 0 |
| `packages/overlay` | 1 | 0 | 0 |
| `packages/web/src/types` | 1 | 0 | 0 |
| `packages/web` | 1 | 0 | 0 |

## 3. 核心底座枢纽（Top Fan-In 被依赖最多的文件，修改需警惕爆炸半径）

| 被依赖文件 | 被引用次数 | 示例调用方（前 3 个） |
| :--- | :---: | :--- |
| `packages/web/src/types/workbench.ts` | 21 | `packages/web/src/App.tsx`, `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/LightboxModal.tsx` … |
| `packages/web/src/lib/labels.ts` | 17 | `packages/web/src/App.tsx`, `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/RemarkDetailCard.tsx` … |
| `packages/web/src/lib/composer-utils.ts` | 12 | `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/WebStage.tsx`, `packages/web/src/components/audio/AudioReviewStage.tsx` … |
| `packages/core/src/types.ts` | 8 | `packages/core/src/attachments.ts`, `packages/core/src/db.ts`, `packages/core/src/exporter.ts` … |
| `packages/web/src/lib/api.ts` | 8 | `packages/web/src/App.tsx`, `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/RemarkDetailCard.tsx` … |
| `packages/core/src/errors.ts` | 5 | `packages/core/src/attachments.ts`, `packages/core/src/index.ts`, `packages/core/src/repository.ts` … |
| `packages/web/src/components/video/video-utils.ts` | 5 | `packages/web/src/App.tsx`, `packages/web/src/components/audio/useAudioPlayback.ts`, `packages/web/src/components/video/VideoFrameOverlay.tsx` … |
| `packages/overlay/src/types.ts` | 4 | `packages/overlay/src/anchor.ts`, `packages/overlay/src/api.ts`, `packages/overlay/src/overlay-app.ts` … |
| `packages/web/src/lib/files.ts` | 4 | `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/UploadImageTargetModal.tsx`, `packages/web/src/components/media/MediaComposerPopover.tsx` … |
| `packages/web/src/components/audio/useAudioPlayback.ts` | 4 | `packages/web/src/components/audio/AudioReviewStage.tsx`, `packages/web/src/components/audio/AudioTransportBar.tsx`, `packages/web/src/components/audio/AudioWaveformCanvas.tsx` … |
| `packages/cli/src/media.ts` | 3 | `packages/cli/src/audio.ts`, `packages/cli/src/cli.ts`, `packages/cli/src/video.ts` |
| `packages/core/src/schema.ts` | 3 | `packages/core/src/db.ts`, `packages/core/src/index.ts`, `packages/core/src/repository.ts` |
| `packages/core/src/video-subtitles.ts` | 3 | `packages/core/src/exporter.ts`, `packages/core/src/index.ts`, `packages/core/src/repository.ts` |
| `packages/core/src/db.ts` | 3 | `packages/core/src/index.ts`, `packages/core/src/repository.ts`, `packages/core/src/workspace.ts` |
| `packages/web/src/components/ui/Modal.tsx` | 3 | `packages/web/src/components/EmbedScriptModal.tsx`, `packages/web/src/components/LightboxModal.tsx`, `packages/web/src/components/UploadImageTargetModal.tsx` |
| `packages/web/src/components/media/useMediaData.ts` | 3 | `packages/web/src/components/audio/AudioReviewStage.tsx`, `packages/web/src/components/media/MediaEmptyState.tsx`, `packages/web/src/components/video/VideoReviewStage.tsx` |
| `packages/core/src/attachments.ts` | 2 | `packages/core/src/index.ts`, `packages/core/src/repository.ts` |
| `packages/core/src/repository.ts` | 2 | `packages/core/src/index.ts`, `packages/core/src/workspace.ts` |
| `packages/core/src/workspace.ts` | 2 | `packages/core/src/index.ts`, `packages/core/src/repository.ts` |
| `packages/overlay/src/selector.ts` | 2 | `packages/overlay/src/anchor.ts`, `packages/overlay/src/overlay-app.ts` |
| `packages/server/src/proxy.ts` | 2 | `packages/server/src/app.ts`, `packages/server/src/index.ts` |
| `packages/server/src/media.ts` | 2 | `packages/server/src/app.ts`, `packages/server/src/video.ts` |
| `packages/web/src/components/ui/DraftingRulers.tsx` | 2 | `packages/web/src/components/ImageCanvasStage.tsx`, `packages/web/src/components/WebStage.tsx` |
| `packages/web/src/components/media/MediaComposerPopover.tsx` | 2 | `packages/web/src/components/audio/AudioReviewStage.tsx`, `packages/web/src/components/video/VideoReviewStage.tsx` |
| `packages/web/src/components/media/MediaEmptyState.tsx` | 2 | `packages/web/src/components/audio/AudioReviewStage.tsx`, `packages/web/src/components/video/VideoReviewStage.tsx` |
