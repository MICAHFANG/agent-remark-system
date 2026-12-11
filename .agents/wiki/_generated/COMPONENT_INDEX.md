# 组件、变体与可复用能力索引（自动生成）

> 解析引擎：`TypeScript Compiler AST v5.9.3` | 扫描源码文件数：`70`
> **防造轮子铁律**：新增组件或 Hook 前，必须先核对下表；优先通过新增 `variant / size / mode / slot` Props 扩展既有组件！

## 1. UI 组件与变体清单（共 26 个，按被复用频次排序）

| 组件名 | 引用次数 | 现有变体 / 关键枚举与插槽 Props | 其他 Props | 文件路径 |
| :--- | :---: | :--- | :--- | :--- |
| **Modal** | 3 | `size?: ModalSize`, `footer?: ReactNode` | `open`, `onClose`, `title?`, `subtitle?`, `children` | `packages/web/src/components/ui/Modal.tsx` |
| **DraftingRulers** | 2 | — | `visible?`, `originX`, `originY`, `scale`, `canvasWidth`, `canvasHeight` (+4) | `packages/web/src/components/ui/DraftingRulers.tsx` |
| **MediaComposerPopover** | 2 | `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | `anchorRect`, `viewportSize`, `openedAt`, `width?`, `dotClassName?`, `dialogLabel` (+17) | `packages/web/src/components/media/MediaComposerPopover.tsx` |
| **MediaEmptyState** | 2 | `kind: MediaKind`, `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | — | `packages/web/src/components/media/MediaEmptyState.tsx` |
| **RULER_SIZE** | 2 | — | — | `packages/web/src/components/ui/DraftingRulers.tsx` |
| **VideoTranscriptPanel** | 2 | `targetKind?: 'video' \| 'audio'` | `segments`, `stats`, `markers`, `remarks`, `currentTimeMs`, `fps` (+10) | `packages/web/src/components/video/VideoTranscriptPanel.tsx` |
| **App** | 1 | — | — | `packages/web/src/App.tsx` |
| **AudioReviewStage** | 1 | `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | `target`, `remarks`, `annotationMode`, `showPins`, `selectedRemarkId`, `focusRequest` (+4) | `packages/web/src/components/audio/AudioReviewStage.tsx` |
| **AudioTransportBar** | 1 | — | `currentTimeMs`, `durationMs`, `isPlaying`, `disabled`, `playbackRate`, `muted` (+10) | `packages/web/src/components/audio/AudioTransportBar.tsx` |
| **AudioWaveformCanvas** | 1 | `waveformStatus: 'idle' \| 'loading' \| 'ready'` | `peaks`, `isFallbackWaveform`, `fallbackReason`, `currentTimeMs`, `durationMs`, `annotationMode` (+16) | `packages/web/src/components/audio/AudioWaveformCanvas.tsx` |
| **Badge** | 1 | `variant?: BadgeVariant`, `size?: BadgeSize`, `icon?: ReactNode` | `children`, `dot?`, `className?`, `title?` | `packages/web/src/components/ui/Badge.tsx` |
| **EmbedScriptModal** | 1 | — | `open`, `onClose`, `apiOrigin` | `packages/web/src/components/EmbedScriptModal.tsx` |
| **ImageCanvasStage** | 1 | `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | `target`, `remarks`, `annotationMode`, `showPins`, `selectedRemarkId`, `focusRequest` (+5) | `packages/web/src/components/ImageCanvasStage.tsx` |
| **LightboxModal** | 1 | — | `image`, `onClose` | `packages/web/src/components/LightboxModal.tsx` |
| **MediaComposerMenu** | 1 | `kind: ComposerCommandKind` | `activeIndex`, `selectedCategory`, `selectedSeverity`, `openUpward`, `onHoverIndex`, `onSelect` | `packages/web/src/components/media/MediaComposerMenu.tsx` |
| **RemarkDetailCard** | 1 | `variant?: 'sidebar' \| 'popover'` | `remark`, `selected?`, `busy?`, `onSelect?`, `onTransitionStatus`, `onDelete` (+1) | `packages/web/src/components/RemarkDetailCard.tsx` |
| **RemarksSidebar** | 1 | — | `state`, `counts`, `statusFilter`, `onChangeStatusFilter`, `scope`, `onChangeScope` (+8) | `packages/web/src/components/RemarksSidebar.tsx` |
| **ToastStack** | 1 | — | `toasts`, `onDismiss` | `packages/web/src/components/ui/Toast.tsx` |
| **TopCommandBar** | 1 | `onCopyForAgent: (mode: 'bundle' \| 'command' \| 'markdown') => Promise<void>`, `proxyReachable: 'unknown' \| 'online' \| 'offline'` | `health`, `targets`, `selection`, `onSelectStage`, `onDeleteImageTarget`, `onDeleteVideoTarget` (+9) | `packages/web/src/components/TopCommandBar.tsx` |
| **TranscriptSegmentCard** | 1 | — | `segment`, `fps`, `isActive`, `isFocused`, `isEditing`, `isRemarking` (+14) | `packages/web/src/components/video/TranscriptSegmentCard.tsx` |
| **UploadImageTargetModal** | 1 | — | `open`, `onClose`, `onUploadFile` | `packages/web/src/components/UploadImageTargetModal.tsx` |
| **VideoFrameOverlay** | 1 | — | `rect`, `dragRegion`, `draftAnchor`, `remarks`, `markers`, `selectedRemarkId` (+5) | `packages/web/src/components/video/VideoFrameOverlay.tsx` |
| **VideoReviewStage** | 1 | `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | `target`, `remarks`, `annotationMode`, `showPins`, `selectedRemarkId`, `focusRequest` (+4) | `packages/web/src/components/video/VideoReviewStage.tsx` |
| **VideoTimeline** | 1 | — | `currentTimeMs`, `durationMs`, `fps`, `isPlaying`, `playbackRate`, `muted` (+11) | `packages/web/src/components/video/VideoTimeline.tsx` |
| **WebStage** | 1 | `proxyReachable: 'unknown' \| 'online' \| 'offline'` | `iframeRef`, `targetUrl`, `proxyUrl`, `currentRoute`, `overlayReady`, `onConfigureTargetUrl` (+4) | `packages/web/src/components/WebStage.tsx` |
| **ImageUploader** | 0 | `size?: 'sm' \| 'md'` | `items`, `onChange`, `onError?`, `maxFiles?`, `enableGlobalPaste?`, `label?` | `packages/web/src/components/ui/ImageUploader.tsx` |

## 2. 自定义 Hooks 索引（共 4 处）

| Hooks | 引用次数 | 文件路径 |
| :--- | :---: | :--- |
| `useAudioPlayback` | 4 | `packages/web/src/components/audio/useAudioPlayback.ts` |
| `useMediaData` | 3 | `packages/web/src/components/media/useMediaData.ts` |
| `useAudioWaveform` | 1 | `packages/web/src/components/audio/useAudioWaveform.ts` |
| `useVideoPlayback` | 1 | `packages/web/src/components/video/useVideoPlayback.ts` |

## 3. 高频共享模块与工具（共 19 处）

| 导出符号（前 6 项） | 引用次数 | 文件路径 |
| :--- | :---: | :--- |
| `STATUS_META`, `FILTER_TABS`, `CATEGORY_OPTIONS`, `CATEGORY_LABEL`, `SEVERITY_OPTIONS`, `SEVERITY_META` (+16) | 17 | `packages/web/src/lib/labels.ts` |
| `clampNumber`, `computeSmartPopoverPosition`, `detectComposerCommandTrigger`, `stripCommandTrigger` | 12 | `packages/web/src/lib/composer-utils.ts` |
| `SCHEMA_VERSION`, `MAX_ATTACHMENTS_PER_REMARK`, `ALLOWED_IMAGE_MIME_TYPES`, `TargetKindSchema`, `RemarkStatusSchema`, `RemarkCategorySchema` (+70) | 8 | `packages/core/src/types.ts` |
| `getHealth`, `updateConfig`, `listTargets`, `deleteTarget`, `uploadImageTarget`, `listRemarks` (+19) | 8 | `packages/web/src/lib/api.ts` |
| `computeContainedVideoRect`, `captureVideoFrameSnapshot`, `isTypingTargetElement` | 5 | `packages/web/src/components/video/video-utils.ts` |
| `AllowedImageMimeType`, `Anchor`, `AttachmentRecord`, `AttachmentResponse`, `CreateRemarkRequest`, `CreateTargetRequest` (+24) | 4 | `packages/overlay/src/types.ts` |
| `isAllowedImageFile`, `inferMimeType`, `readFileAsDataUrl`, `filesToDraftAttachments`, `extractImageFilesFromClipboard`, `extractImageFilesFromDataTransfer` | 4 | `packages/web/src/lib/files.ts` |
| `computeTargetRef`, `parsePositiveInt`, `parseDurationMs`, `runFfprobeJson`, `resolveExistingMediaFile`, `readJsonObject` (+3) | 3 | `packages/cli/src/media.ts` |
| `openArsDb` | 3 | `packages/core/src/db.ts` |
| `metaTable`, `countersTable`, `targetsTable`, `remarksTable`, `attachmentsTable`, `videoSegmentsTable` (+2) | 3 | `packages/core/src/schema.ts` |
| `msToFrame`, `formatTimeMs`, `parseSrt`, `parseVtt`, `parseSubtitleFileContent` | 3 | `packages/core/src/video-subtitles.ts` |
| `SAFE_FILENAME_REGEX`, `assertSafeAttachmentFilename`, `resolveSafeAttachmentPath`, `sanitizeOriginalFilename`, `generateAttachmentFilename`, `detectImageMimeType` (+4) | 2 | `packages/core/src/attachments.ts` |
| `createArsRepository`, `openArsWorkspace` | 2 | `packages/core/src/repository.ts` |
| `ARS_DIR_NAME`, `ARS_DB_FILENAME`, `ARS_ATTACHMENTS_DIR_NAME`, `getArsPaths`, `findArsRoot`, `requireArsRoot` (+1) | 2 | `packages/core/src/workspace.ts` |
| `escapeCssIdent`, `isOverlayElement`, `buildCssSelector`, `buildFallbackSelectors`, `extractTextExcerpt`, `findSectionTitle` (+2) | 2 | `packages/overlay/src/selector.ts` |
| `VIDEO_MIME_BY_EXT`, `AUDIO_MIME_BY_EXT`, `getMediaMimeType`, `getAudioMimeType`, `resolveRegisteredTargetMediaFile`, `resolveRegisteredTargetAudioFile` (+2) | 2 | `packages/server/src/media.ts` |
| `buildOverlayScriptTag`, `injectOverlayScript`, `stripFrameAncestorsFromCsp`, `renderProxyErrorPage`, `createProxyServer` | 2 | `packages/server/src/proxy.ts` |
| `resolveOverlayConfig` | 1 | `packages/overlay/src/api.ts` |
| `computeSmartPopoverPosition`, `detectCommandTrigger`, `stripCommandTrigger` | 1 | `packages/overlay/src/composer-utils.ts` |
