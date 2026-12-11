# 组件、变体与可复用能力索引（自动生成）

> 解析引擎：`TypeScript Compiler AST v5.9.3` | 扫描源码文件数：`60`
> **防造轮子铁律**：新增组件或 Hook 前，必须先核对下表；优先通过新增 `variant / size / mode / slot` Props 扩展既有组件！

## 1. UI 组件与变体清单（共 22 个，按被复用频次排序）

| 组件名 | 引用次数 | 现有变体 / 关键枚举与插槽 Props | 其他 Props | 文件路径 |
| :--- | :---: | :--- | :--- | :--- |
| **Modal** | 3 | `size?: ModalSize`, `footer?: ReactNode` | `open`, `onClose`, `title?`, `subtitle?`, `children` | `packages/web/src/components/ui/Modal.tsx` |
| **DraftingRulers** | 2 | — | `visible?`, `originX`, `originY`, `scale`, `canvasWidth`, `canvasHeight` (+4) | `packages/web/src/components/ui/DraftingRulers.tsx` |
| **RULER_SIZE** | 2 | — | — | `packages/web/src/components/ui/DraftingRulers.tsx` |
| **App** | 1 | — | — | `packages/web/src/App.tsx` |
| **Badge** | 1 | `variant?: BadgeVariant`, `size?: BadgeSize`, `icon?: ReactNode` | `children`, `dot?`, `className?`, `title?` | `packages/web/src/components/ui/Badge.tsx` |
| **EmbedScriptModal** | 1 | — | `open`, `onClose`, `apiOrigin` | `packages/web/src/components/EmbedScriptModal.tsx` |
| **ImageCanvasStage** | 1 | `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | `target`, `remarks`, `annotationMode`, `showPins`, `selectedRemarkId`, `focusRequest` (+5) | `packages/web/src/components/ImageCanvasStage.tsx` |
| **LightboxModal** | 1 | — | `image`, `onClose` | `packages/web/src/components/LightboxModal.tsx` |
| **RemarkDetailCard** | 1 | `variant?: 'sidebar' \| 'popover'` | `remark`, `selected?`, `busy?`, `onSelect?`, `onTransitionStatus`, `onDelete` (+1) | `packages/web/src/components/RemarkDetailCard.tsx` |
| **RemarksSidebar** | 1 | — | `state`, `counts`, `statusFilter`, `onChangeStatusFilter`, `scope`, `onChangeScope` (+8) | `packages/web/src/components/RemarksSidebar.tsx` |
| **ToastStack** | 1 | — | `toasts`, `onDismiss` | `packages/web/src/components/ui/Toast.tsx` |
| **TopCommandBar** | 1 | `onCopyForAgent: (mode: 'bundle' \| 'command' \| 'markdown') => Promise<void>`, `proxyReachable: 'unknown' \| 'online' \| 'offline'` | `health`, `targets`, `selection`, `onSelectStage`, `onDeleteImageTarget`, `onDeleteVideoTarget` (+8) | `packages/web/src/components/TopCommandBar.tsx` |
| **TranscriptSegmentCard** | 1 | — | `segment`, `fps`, `isActive`, `isFocused`, `isEditing`, `isRemarking` (+14) | `packages/web/src/components/video/TranscriptSegmentCard.tsx` |
| **UploadImageTargetModal** | 1 | — | `open`, `onClose`, `onUploadFile` | `packages/web/src/components/UploadImageTargetModal.tsx` |
| **VideoEmptyState** | 1 | `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | — | `packages/web/src/components/video/VideoEmptyState.tsx` |
| **VideoFrameComposer** | 1 | `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | `anchor`, `openedAt`, `initialContent?`, `sourceMarkerLabel?`, `videoRect`, `viewportSize` (+4) | `packages/web/src/components/video/VideoFrameComposer.tsx` |
| **VideoFrameOverlay** | 1 | — | `rect`, `dragRegion`, `draftAnchor`, `remarks`, `markers`, `selectedRemarkId` (+5) | `packages/web/src/components/video/VideoFrameOverlay.tsx` |
| **VideoReviewStage** | 1 | `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | `target`, `remarks`, `annotationMode`, `showPins`, `selectedRemarkId`, `focusRequest` (+4) | `packages/web/src/components/video/VideoReviewStage.tsx` |
| **VideoTimeline** | 1 | — | `currentTimeMs`, `durationMs`, `fps`, `isPlaying`, `playbackRate`, `muted` (+11) | `packages/web/src/components/video/VideoTimeline.tsx` |
| **VideoTranscriptPanel** | 1 | — | `segments`, `stats`, `markers`, `remarks`, `currentTimeMs`, `fps` (+10) | `packages/web/src/components/video/VideoTranscriptPanel.tsx` |
| **WebStage** | 1 | `proxyReachable: 'unknown' \| 'online' \| 'offline'` | `iframeRef`, `targetUrl`, `proxyUrl`, `currentRoute`, `overlayReady`, `onConfigureTargetUrl` (+4) | `packages/web/src/components/WebStage.tsx` |
| **ImageUploader** | 0 | `size?: 'sm' \| 'md'` | `items`, `onChange`, `onError?`, `maxFiles?`, `enableGlobalPaste?`, `label?` | `packages/web/src/components/ui/ImageUploader.tsx` |

## 2. 自定义 Hooks 索引（共 2 处）

| Hooks | 引用次数 | 文件路径 |
| :--- | :---: | :--- |
| `useVideoData` | 1 | `packages/web/src/components/video/useVideoData.ts` |
| `useVideoPlayback` | 1 | `packages/web/src/components/video/useVideoPlayback.ts` |

## 3. 高频共享模块与工具（共 17 处）

| 导出符号（前 6 项） | 引用次数 | 文件路径 |
| :--- | :---: | :--- |
| `STATUS_META`, `FILTER_TABS`, `CATEGORY_OPTIONS`, `CATEGORY_LABEL`, `SEVERITY_OPTIONS`, `SEVERITY_META` (+11) | 12 | `packages/web/src/lib/labels.ts` |
| `SCHEMA_VERSION`, `MAX_ATTACHMENTS_PER_REMARK`, `ALLOWED_IMAGE_MIME_TYPES`, `TargetKindSchema`, `RemarkStatusSchema`, `RemarkCategorySchema` (+62) | 8 | `packages/core/src/types.ts` |
| `clampNumber`, `computeSmartPopoverPosition`, `detectComposerCommandTrigger`, `stripCommandTrigger` | 7 | `packages/web/src/lib/composer-utils.ts` |
| `getHealth`, `updateConfig`, `listTargets`, `deleteTarget`, `uploadImageTarget`, `listRemarks` (+16) | 6 | `packages/web/src/lib/api.ts` |
| `AllowedImageMimeType`, `Anchor`, `AttachmentRecord`, `AttachmentResponse`, `CreateRemarkRequest`, `CreateTargetRequest` (+24) | 4 | `packages/overlay/src/types.ts` |
| `computeContainedVideoRect`, `captureVideoFrameSnapshot`, `isTypingTargetElement` | 4 | `packages/web/src/components/video/video-utils.ts` |
| `isAllowedImageFile`, `inferMimeType`, `readFileAsDataUrl`, `filesToDraftAttachments`, `extractImageFilesFromClipboard`, `extractImageFilesFromDataTransfer` | 4 | `packages/web/src/lib/files.ts` |
| `openArsDb` | 3 | `packages/core/src/db.ts` |
| `metaTable`, `countersTable`, `targetsTable`, `remarksTable`, `attachmentsTable`, `videoSegmentsTable` (+2) | 3 | `packages/core/src/schema.ts` |
| `msToFrame`, `formatTimeMs`, `parseSrt`, `parseVtt`, `parseSubtitleFileContent` | 3 | `packages/core/src/video-subtitles.ts` |
| `SAFE_FILENAME_REGEX`, `assertSafeAttachmentFilename`, `resolveSafeAttachmentPath`, `sanitizeOriginalFilename`, `generateAttachmentFilename`, `detectImageMimeType` (+4) | 2 | `packages/core/src/attachments.ts` |
| `createArsRepository`, `openArsWorkspace` | 2 | `packages/core/src/repository.ts` |
| `ARS_DIR_NAME`, `ARS_DB_FILENAME`, `ARS_ATTACHMENTS_DIR_NAME`, `getArsPaths`, `findArsRoot`, `requireArsRoot` (+1) | 2 | `packages/core/src/workspace.ts` |
| `escapeCssIdent`, `isOverlayElement`, `buildCssSelector`, `buildFallbackSelectors`, `extractTextExcerpt`, `findSectionTitle` (+2) | 2 | `packages/overlay/src/selector.ts` |
| `buildOverlayScriptTag`, `injectOverlayScript`, `stripFrameAncestorsFromCsp`, `renderProxyErrorPage`, `createProxyServer` | 2 | `packages/server/src/proxy.ts` |
| `resolveOverlayConfig` | 1 | `packages/overlay/src/api.ts` |
| `computeSmartPopoverPosition`, `detectCommandTrigger`, `stripCommandTrigger` | 1 | `packages/overlay/src/composer-utils.ts` |
