# 组件、变体与可复用能力索引（自动生成）

> 解析引擎：`TypeScript Compiler AST v5.9.3` | 扫描源码文件数：`44`
> **防造轮子铁律**：新增组件或 Hook 前，必须先核对下表；优先通过新增 `variant / size / mode / slot` Props 扩展既有组件！

## 1. UI 组件与变体清单（共 13 个，按被复用频次排序）

| 组件名 | 引用次数 | 现有变体 / 关键枚举与插槽 Props | 其他 Props | 文件路径 |
| :--- | :---: | :--- | :--- | :--- |
| **Badge** | 4 | `variant?: BadgeVariant`, `size?: BadgeSize`, `icon?: ReactNode` | `children`, `dot?`, `className?`, `title?` | `packages/web/src/components/ui/Badge.tsx` |
| **Modal** | 3 | `size?: ModalSize`, `footer?: ReactNode` | `open`, `onClose`, `title?`, `subtitle?`, `children` | `packages/web/src/components/ui/Modal.tsx` |
| **App** | 1 | — | — | `packages/web/src/App.tsx` |
| **EmbedScriptModal** | 1 | — | `open`, `onClose`, `apiOrigin` | `packages/web/src/components/EmbedScriptModal.tsx` |
| **ImageCanvasStage** | 1 | `onNotify: (variant: 'info' \| 'success' \| 'error', message: string) => void` | `target`, `remarks`, `annotationMode`, `showPins`, `selectedRemarkId`, `focusRequest` (+3) | `packages/web/src/components/ImageCanvasStage.tsx` |
| **ImageUploader** | 1 | `size?: 'sm' \| 'md'` | `items`, `onChange`, `onError?`, `maxFiles?`, `enableGlobalPaste?`, `label?` | `packages/web/src/components/ui/ImageUploader.tsx` |
| **LightboxModal** | 1 | — | `image`, `onClose` | `packages/web/src/components/LightboxModal.tsx` |
| **RemarkDetailCard** | 1 | `variant?: 'sidebar' \| 'popover'` | `remark`, `selected?`, `busy?`, `onSelect?`, `onTransitionStatus`, `onDelete` (+1) | `packages/web/src/components/RemarkDetailCard.tsx` |
| **RemarksSidebar** | 1 | — | `state`, `counts`, `statusFilter`, `onChangeStatusFilter`, `scope`, `onChangeScope` (+8) | `packages/web/src/components/RemarksSidebar.tsx` |
| **ToastStack** | 1 | — | `toasts`, `onDismiss` | `packages/web/src/components/ui/Toast.tsx` |
| **TopCommandBar** | 1 | `onCopyForAgent: (mode: 'bundle' \| 'command' \| 'markdown') => Promise<void>`, `proxyReachable: 'unknown' \| 'online' \| 'offline'` | `health`, `targets`, `selection`, `onSelectStage`, `onDeleteImageTarget`, `onOpenUploadModal` (+7) | `packages/web/src/components/TopCommandBar.tsx` |
| **UploadImageTargetModal** | 1 | — | `open`, `onClose`, `onUploadFile` | `packages/web/src/components/UploadImageTargetModal.tsx` |
| **WebStage** | 1 | `proxyReachable: 'unknown' \| 'online' \| 'offline'` | `iframeRef`, `targetUrl`, `proxyUrl`, `currentRoute`, `overlayReady`, `onConfigureTargetUrl` (+4) | `packages/web/src/components/WebStage.tsx` |

## 2. 自定义 Hooks 索引（共 0 处）

_当前未检测到导出的 `use*` Hooks。_

## 3. 高频共享模块与工具（共 13 处）

| 导出符号（前 6 项） | 引用次数 | 文件路径 |
| :--- | :---: | :--- |
| `SCHEMA_VERSION`, `MAX_ATTACHMENTS_PER_REMARK`, `ALLOWED_IMAGE_MIME_TYPES`, `TargetKindSchema`, `RemarkStatusSchema`, `RemarkCategorySchema` (+43) | 7 | `packages/core/src/types.ts` |
| `STATUS_META`, `FILTER_TABS`, `CATEGORY_OPTIONS`, `CATEGORY_LABEL`, `SEVERITY_OPTIONS`, `SEVERITY_META` (+3) | 5 | `packages/web/src/lib/labels.ts` |
| `AllowedImageMimeType`, `Anchor`, `AttachmentRecord`, `AttachmentResponse`, `CreateRemarkRequest`, `CreateTargetRequest` (+23) | 4 | `packages/overlay/src/types.ts` |
| `openArsDb` | 3 | `packages/core/src/db.ts` |
| `metaTable`, `countersTable`, `targetsTable`, `remarksTable`, `attachmentsTable`, `arsSchema` | 3 | `packages/core/src/schema.ts` |
| `getHealth`, `updateConfig`, `listTargets`, `deleteTarget`, `uploadImageTarget`, `listRemarks` (+9) | 3 | `packages/web/src/lib/api.ts` |
| `isAllowedImageFile`, `inferMimeType`, `readFileAsDataUrl`, `filesToDraftAttachments`, `extractImageFilesFromClipboard`, `extractImageFilesFromDataTransfer` | 3 | `packages/web/src/lib/files.ts` |
| `SAFE_FILENAME_REGEX`, `assertSafeAttachmentFilename`, `resolveSafeAttachmentPath`, `sanitizeOriginalFilename`, `generateAttachmentFilename`, `detectImageMimeType` (+4) | 2 | `packages/core/src/attachments.ts` |
| `createArsRepository`, `openArsWorkspace` | 2 | `packages/core/src/repository.ts` |
| `ARS_DIR_NAME`, `ARS_DB_FILENAME`, `ARS_ATTACHMENTS_DIR_NAME`, `getArsPaths`, `findArsRoot`, `requireArsRoot` (+1) | 2 | `packages/core/src/workspace.ts` |
| `escapeCssIdent`, `isOverlayElement`, `buildCssSelector`, `buildFallbackSelectors`, `extractTextExcerpt`, `findSectionTitle` (+2) | 2 | `packages/overlay/src/selector.ts` |
| `buildOverlayScriptTag`, `injectOverlayScript`, `stripFrameAncestorsFromCsp`, `renderProxyErrorPage`, `createProxyServer` | 2 | `packages/server/src/proxy.ts` |
| `resolveOverlayConfig` | 1 | `packages/overlay/src/api.ts` |
