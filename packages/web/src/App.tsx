import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import type {
  HealthResponse,
  RemarkStatus,
  RemarkStatusCounts,
  RemarkStatusFilter,
  RemarkWithRelations,
  TargetRecord,
} from '@ars/core/types';
import { AudioReviewStage } from './components/audio/AudioReviewStage';
import { EmbedScriptModal } from './components/EmbedScriptModal';
import { ImageCanvasStage } from './components/ImageCanvasStage';
import { LightboxModal } from './components/LightboxModal';
import { RemarksSidebar } from './components/RemarksSidebar';
import { TopCommandBar } from './components/TopCommandBar';
import { ToastStack } from './components/ui/Toast';
import { UploadImageTargetModal } from './components/UploadImageTargetModal';
import { VideoReviewStage } from './components/video/VideoReviewStage';
import { WebStage } from './components/WebStage';
import {
  deleteRemark,
  deleteTarget,
  exportRemarksMarkdown,
  getHealth,
  listRemarks,
  listTargets,
  resolveProxyUrl,
  updateConfig,
  updateRemark,
  uploadImageTarget,
} from './lib/api';
import {
  getAudioAnchorRange,
  getAudioAnchorSegmentId,
  getAudioAnchorTimeMs,
  getVideoAnchorSegmentId,
  getVideoAnchorTimeMs,
} from './lib/labels';
import type {
  AnnotationMode,
  AsyncResource,
  FocusRequest,
  LightboxImage,
  OverlayMessage,
  SidebarScope,
  StageSelection,
  ToastItem,
  WorkbenchMessage,
  WorkbenchRemarksState,
} from './types/workbench';

import { isTypingTargetElement } from './components/video/video-utils';

const EMPTY_COUNTS: RemarkStatusCounts = {
  open: 0,
  in_progress: 0,
  resolved: 0,
  dismissed: 0,
  total: 0,
};

export function App() {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const pendingWebFocusRef = useRef<{
    remarkId: string;
    routeOrRef?: string;
  } | null>(null);

  const [bootState, setBootState] = useState<
    AsyncResource<{ health: HealthResponse; targets: TargetRecord[] }>
  >({ status: 'loading' });
  const [remarksState, setRemarksState] = useState<WorkbenchRemarksState>({
    status: 'loading',
  });
  const [counts, setCounts] = useState<RemarkStatusCounts>(EMPTY_COUNTS);

  const [selection, setSelection] = useState<StageSelection>({ kind: 'web' });
  const [annotationMode, setAnnotationMode] = useState<AnnotationMode>('off');
  const [showPins, setShowPins] = useState(true);
  const [statusFilter, setStatusFilter] = useState<RemarkStatusFilter>('all');
  const [scope, setScope] = useState<SidebarScope>('current');
  const [selectedRemarkId, setSelectedRemarkId] = useState<string | null>(null);
  const [imageFocusRequest, setImageFocusRequest] =
    useState<FocusRequest | null>(null);
  const [videoFocusRequest, setVideoFocusRequest] =
    useState<FocusRequest | null>(null);
  const [audioFocusRequest, setAudioFocusRequest] =
    useState<FocusRequest | null>(null);

  const [currentRoute, setCurrentRoute] = useState('/');
  const [overlayReady, setOverlayReady] = useState(false);
  const [proxyReachable, setProxyReachable] = useState<
    'unknown' | 'online' | 'offline'
  >('unknown');
  const [iframeReloadKey, setIframeReloadKey] = useState(0);

  const [busyRemarkIds, setBusyRemarkIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(
    null,
  );
  const [embedModalOpen, setEmbedModalOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);

  const pushToast = useCallback(
    (variant: ToastItem['variant'], message: string) => {
      const id = crypto.randomUUID();
      setToasts((prev) => [...prev.slice(-2), { id, variant, message }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 3000);
    },
    [],
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const postToOverlay = useCallback((message: WorkbenchMessage) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(message, '*');
  }, []);

  const refreshRemarks = useCallback(async () => {
    try {
      const res = await listRemarks({ status: 'all' });
      setRemarksState({ status: 'ready', data: res.remarks });
      setCounts(res.counts);
    } catch (err) {
      setRemarksState({
        status: 'error',
        message: err instanceof Error ? err.message : '加载批注清单失败',
      });
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    setBootState((prev) =>
      prev.status === 'ready' ? prev : { status: 'loading' },
    );
    try {
      const [healthRes, targetsRes, remarksRes] = await Promise.all([
        getHealth(),
        listTargets(),
        listRemarks({ status: 'all' }),
      ]);
      setBootState({
        status: 'ready',
        data: { health: healthRes, targets: targetsRes.targets },
      });
      setRemarksState({ status: 'ready', data: remarksRes.remarks });
      setCounts(remarksRes.counts);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '无法连接 ARS 本地服务';
      setBootState({ status: 'error', message });
      setRemarksState({ status: 'error', message });
    }
  }, []);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  // Silent background polling & focus refresh so Agent `ars resolve --note`
  // or `ars import-videos` updates appear automatically in the workbench.
  useEffect(() => {
    const sync = async (includeTargets: boolean) => {
      if (document.visibilityState !== 'visible') return;
      try {
        if (includeTargets) {
          const [h, t, r] = await Promise.all([
            getHealth(),
            listTargets(),
            listRemarks({ status: 'all' }),
          ]);
          setBootState((prev) =>
            prev.status === 'ready'
              ? { status: 'ready', data: { health: h, targets: t.targets } }
              : prev,
          );
          setRemarksState({ status: 'ready', data: r.remarks });
          setCounts(r.counts);
        } else {
          const r = await listRemarks({ status: 'all' });
          setRemarksState({ status: 'ready', data: r.remarks });
          setCounts(r.counts);
        }
      } catch {
        // Silent background sync
      }
    };
    const timer = window.setInterval(() => void sync(false), 5000);
    const onFocus = () => void sync(true);
    const onVis = () => {
      if (document.visibilityState === 'visible') void sync(true);
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const health = bootState.status === 'ready' ? bootState.data.health : null;
  const targets = useMemo(
    () => (bootState.status === 'ready' ? bootState.data.targets : []),
    [bootState],
  );

  const proxyUrl = useMemo(
    () => (health ? resolveProxyUrl(health) : null),
    [health],
  );

  const activeTargetId = useMemo(() => {
    if (
      selection.kind === 'image' ||
      selection.kind === 'video' ||
      selection.kind === 'audio'
    ) {
      return selection.targetId || null;
    }
    return targets.find((t) => t.kind === 'web')?.id ?? null;
  }, [selection, targets]);

  const activeImageTarget = useMemo(() => {
    if (selection.kind !== 'image') return null;
    return targets.find((t) => t.kind === 'image' && t.id === selection.targetId) ?? null;
  }, [selection, targets]);

  const activeVideoTarget = useMemo(() => {
    if (selection.kind !== 'video') return null;
    return targets.find((t) => t.kind === 'video' && t.id === selection.targetId) ?? null;
  }, [selection, targets]);

  const activeAudioTarget = useMemo(() => {
    if (selection.kind !== 'audio') return null;
    return targets.find((t) => t.kind === 'audio' && t.id === selection.targetId) ?? null;
  }, [selection, targets]);

  // If user is on empty video/audio stage and a target is imported via CLI, auto-select it
  useEffect(() => {
    if (selection.kind === 'video' && !selection.targetId) {
      const firstVideo = targets.find((t) => t.kind === 'video');
      if (firstVideo) {
        setSelection({ kind: 'video', targetId: firstVideo.id });
      }
      return;
    }
    if (selection.kind === 'audio' && !selection.targetId) {
      const firstAudio = targets.find((t) => t.kind === 'audio');
      if (firstAudio) {
        setSelection({ kind: 'audio', targetId: firstAudio.id });
      }
    }
  }, [selection, targets]);

  const handleChangeMode = useCallback(
    (nextMode: AnnotationMode) => {
      setAnnotationMode(nextMode);
      if (selection.kind === 'web') {
        postToOverlay({
          source: 'ars-workbench',
          type: 'ars:set-mode',
          payload: { mode: nextMode },
        });
      }
    },
    [postToOverlay, selection.kind],
  );

  const handleTogglePins = useCallback(() => {
    setShowPins((prev) => {
      const next = !prev;
      if (selection.kind === 'web') {
        postToOverlay({
          source: 'ars-workbench',
          type: 'ars:toggle-pins',
          payload: { visible: next },
        });
      }
      pushToast('info', next ? '已显示画布钉标' : '已隐藏画布钉标');
      return next;
    });
  }, [postToOverlay, pushToast, selection.kind]);

  // Global keyboard shortcuts: C (element/point), R (region), H (toggle pins), Esc (browse)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTargetElement(event.target)) return;
      if (embedModalOpen || uploadModalOpen || lightboxImage) return;

      const key = event.key.toLowerCase();
      if (key === 'c') {
        event.preventDefault();
        const nextMode = annotationMode === 'element' ? 'off' : 'element';
        handleChangeMode(nextMode);
        pushToast(
          'info',
          nextMode === 'element'
            ? selection.kind === 'audio'
              ? '已切换：波形打点'
              : selection.kind === 'video'
                ? '已切换：画面打点'
                : '已切换：点选元素'
            : '已切换：浏览模式',
        );
      } else if (key === 'r') {
        event.preventDefault();
        const nextMode = annotationMode === 'region' ? 'off' : 'region';
        handleChangeMode(nextMode);
        pushToast(
          'info',
          nextMode === 'region'
            ? selection.kind === 'audio'
              ? '已切换：框选区间'
              : selection.kind === 'video'
                ? '已切换：框选画面'
                : '已切换：框选区域'
            : '已切换：浏览模式',
        );
      } else if (key === 'h') {
        event.preventDefault();
        handleTogglePins();
      } else if (key === 'escape' && annotationMode !== 'off') {
        event.preventDefault();
        handleChangeMode('off');
        pushToast('info', '已切换：浏览模式');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    annotationMode,
    embedModalOpen,
    handleChangeMode,
    handleTogglePins,
    lightboxImage,
    pushToast,
    selection.kind,
    uploadModalOpen,
  ]);

  // postMessage bridge listener from overlay.js
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as OverlayMessage | null | undefined;
      if (!data || typeof data !== 'object' || data.source !== 'ars-overlay') {
        return;
      }

      switch (data.type) {
        case 'ars:ready': {
          setOverlayReady(true);
          setProxyReachable('online');
          if (data.payload?.route) {
            setCurrentRoute(data.payload.route);
          }
          postToOverlay({
            source: 'ars-workbench',
            type: 'ars:set-mode',
            payload: { mode: annotationMode },
          });
          postToOverlay({
            source: 'ars-workbench',
            type: 'ars:toggle-pins',
            payload: { visible: showPins },
          });
          if (pendingWebFocusRef.current) {
            const pending = pendingWebFocusRef.current;
            pendingWebFocusRef.current = null;
            postToOverlay({
              source: 'ars-workbench',
              type: 'ars:focus-remark',
              payload: pending,
            });
          }
          break;
        }
        case 'ars:route-change': {
          setCurrentRoute(data.payload.route);
          break;
        }
        case 'ars:remarks-changed': {
          void Promise.all([
            refreshRemarks(),
            getHealth()
              .then((h) => {
                setBootState((prev) =>
                  prev.status === 'ready'
                    ? { status: 'ready', data: { ...prev.data, health: h } }
                    : prev,
                );
              })
              .catch(() => undefined),
          ]);
          break;
        }
        case 'ars:select-remark': {
          setSelectedRemarkId(data.payload.remarkId);
          break;
        }
        default:
          break;
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [annotationMode, postToOverlay, refreshRemarks, showPins]);

  const handleUpdateTargetUrl = async (nextUrl: string | null) => {
    try {
      await updateConfig(nextUrl);
      setOverlayReady(false);
      setProxyReachable('unknown');
      setIframeReloadKey((k) => k + 1);
      await refreshWorkspace();
      pushToast(
        'success',
        nextUrl ? `已切换预览目标为 ${nextUrl}` : '已清除预览目标地址',
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : '更新目标地址失败',
      );
    }
  };

  const handleUploadImageFile = useCallback(
    async (file: File, title?: string) => {
      try {
        const res = await uploadImageTarget({ kind: 'file', file, title });
        await refreshWorkspace();
        setSelection({ kind: 'image', targetId: res.target.id });
        pushToast('success', `已创建设计图画布「${res.target.title}」`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '设计图上传失败';
        pushToast('error', msg);
        throw err;
      }
    },
    [pushToast, refreshWorkspace],
  );

  const handleDeleteImageTarget = async (target: TargetRecord) => {
    try {
      await deleteTarget(target.id);
      if (selection.kind === 'image' && selection.targetId === target.id) {
        setSelection({ kind: 'web' });
      }
      await refreshWorkspace();
      pushToast('info', `已删除设计图「${target.title}」`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : '删除设计图失败',
      );
    }
  };

  const handleDeleteVideoTarget = async (target: TargetRecord) => {
    try {
      await deleteTarget(target.id);
      if (selection.kind === 'video' && selection.targetId === target.id) {
        const nextVideo = targets.find(
          (t) => t.kind === 'video' && t.id !== target.id,
        );
        setSelection({
          kind: 'video',
          targetId: nextVideo ? nextVideo.id : '',
        });
      }
      await refreshWorkspace();
      pushToast('info', `已删除视频「${target.title}」`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : '删除视频失败',
      );
    }
  };

  const handleDeleteAudioTarget = async (target: TargetRecord) => {
    try {
      await deleteTarget(target.id);
      if (selection.kind === 'audio' && selection.targetId === target.id) {
        const nextAudio = targets.find(
          (t) => t.kind === 'audio' && t.id !== target.id,
        );
        setSelection({
          kind: 'audio',
          targetId: nextAudio ? nextAudio.id : '',
        });
      }
      await refreshWorkspace();
      pushToast('info', `已删除音频「${target.title}」`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : '删除音频失败',
      );
    }
  };

  const handleSelectRemark = (remark: RemarkWithRelations) => {
    setSelectedRemarkId(remark.id);
    const targetKind = remark.target?.kind;
    const isAudioRemark =
      targetKind === 'audio' || remark.anchor.kind.startsWith('audio-');

    if (isAudioRemark) {
      const range = getAudioAnchorRange(remark.anchor);
      setSelection({ kind: 'audio', targetId: remark.targetId });
      setAudioFocusRequest({
        remarkId: remark.id,
        nonce: Date.now(),
        timeMs: getAudioAnchorTimeMs(remark.anchor) ?? undefined,
        endMs: range?.endMs,
        segmentId: getAudioAnchorSegmentId(remark.anchor),
      });
      return;
    }

    const isVideoRemark =
      targetKind === 'video' || remark.anchor.kind.startsWith('video-');

    if (isVideoRemark) {
      setSelection({ kind: 'video', targetId: remark.targetId });
      setVideoFocusRequest({
        remarkId: remark.id,
        nonce: Date.now(),
        timeMs: getVideoAnchorTimeMs(remark.anchor) ?? undefined,
        segmentId: getVideoAnchorSegmentId(remark.anchor),
      });
      return;
    }

    const isImageRemark =
      targetKind === 'image' || remark.anchor.kind.startsWith('image-');

    if (isImageRemark) {
      setSelection({ kind: 'image', targetId: remark.targetId });
      setImageFocusRequest({ remarkId: remark.id, nonce: Date.now() });
      return;
    }

    if (selection.kind !== 'web') {
      pendingWebFocusRef.current = {
        remarkId: remark.id,
        routeOrRef: remark.routeOrRef,
      };
      setOverlayReady(false);
      setSelection({ kind: 'web' });
      return;
    }

    postToOverlay({
      source: 'ars-workbench',
      type: 'ars:focus-remark',
      payload: {
        remarkId: remark.id,
        routeOrRef: remark.routeOrRef,
      },
    });
  };

  const handleTransitionStatus = async (
    remark: RemarkWithRelations,
    nextStatus: RemarkStatus,
  ) => {
    setBusyRemarkIds((prev) => new Set(prev).add(remark.id));
    try {
      await updateRemark(remark.id, { status: nextStatus });
      await refreshRemarks();
      postToOverlay({
        source: 'ars-workbench',
        type: 'ars:refresh',
        payload: {},
      });
      pushToast(
        'success',
        nextStatus === 'resolved'
          ? `批注 #${remark.seqNo} 已标记为解决`
          : nextStatus === 'open'
            ? `批注 #${remark.seqNo} 已重新打开`
            : `批注 #${remark.seqNo} 已更新为处理中`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : '更新批注状态失败',
      );
    } finally {
      setBusyRemarkIds((prev) => {
        const next = new Set(prev);
        next.delete(remark.id);
        return next;
      });
    }
  };

  const handleDeleteRemark = async (remark: RemarkWithRelations) => {
    setBusyRemarkIds((prev) => new Set(prev).add(remark.id));
    try {
      await deleteRemark(remark.id);
      if (selectedRemarkId === remark.id) {
        setSelectedRemarkId(null);
      }
      await refreshRemarks();
      postToOverlay({
        source: 'ars-workbench',
        type: 'ars:refresh',
        payload: {},
      });
      pushToast('info', `已删除批注 #${remark.seqNo}`);
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : '删除批注失败',
      );
    } finally {
      setBusyRemarkIds((prev) => {
        const next = new Set(prev);
        next.delete(remark.id);
        return next;
      });
    }
  };

  const handleCopyForAgent = async (
    mode: 'bundle' | 'command' | 'markdown',
  ) => {
    try {
      if (mode === 'command') {
        const cmd =
          '请处理当前项目的 ARS 批注：\n1. 运行 `ars pull --status open --format md` 获取完整批注与参考图绝对路径\n2. 使用 read_file 查看参考图并完成代码修复\n3. 修复后运行 `ars resolve <seq_no...> --note "<修复说明>"` 回写状态';
        await navigator.clipboard.writeText(cmd);
        pushToast('success', '已复制 Agent 拉取指令');
        return;
      }

      const { markdown, payload } = await exportRemarksMarkdown('open');
      if (mode === 'markdown') {
        await navigator.clipboard.writeText(markdown);
        pushToast('success', '已复制待处理批注 Markdown');
        return;
      }

      const openCount = payload?.count ?? counts.open;
      const diffCount = payload?.transcriptDiffs?.length ?? 0;
      const text =
        openCount === 0 && diffCount === 0
          ? '当前没有待处理的 ARS 批注。如需全量核对可运行 `ars pull --status all`。'
          : `请根据以下 ${openCount} 条 ARS 可视化批注${diffCount > 0 ? `及 ${diffCount} 条文稿改字差异` : ''}处理修改（如需最新附件路径请运行 \`ars pull --status open\`，若有参考图或视频截帧快照请使用 \`read_file\` 查看附件绝对路径，修复后执行 \`ars resolve <seq_no...> --note "<修复说明>"\`）：\n\n${markdown}`;

      await navigator.clipboard.writeText(text);
      pushToast(
        'success',
        diffCount > 0
          ? `已复制 ${openCount} 条批注与 ${diffCount} 条文稿修改，可直接粘贴给 Agent`
          : `已复制 ${openCount} 条结构化批注与定位信息，可直接粘贴给 Agent`,
      );
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : '复制到剪贴板失败',
      );
    }
  };

  // Boot Loading State
  if (bootState.status === 'loading') {
    return (
      <div className="h-screen w-screen bg-[#101010] ars-canvas-grid flex items-center justify-center">
        <div className="flex flex-col items-center gap-3 px-6 py-5 rounded-[10px] bg-[#111111] border border-[#333333] text-[#f5f5f5]">
          <Loader2 className="w-6 h-6 animate-spin text-[#888888]" />
          <p className="text-[12px] font-medium text-[#f5f5f5]">
            正在连接 ARS 批注工作台...
          </p>
        </div>
      </div>
    );
  }

  // Boot Error State
  if (bootState.status === 'error') {
    return (
      <div className="h-screen w-screen bg-[#101010] ars-canvas-grid flex items-center justify-center p-6">
        <div className="max-w-[420px] w-full rounded-[10px] border border-[#b85c5c] bg-[#111111] p-6 text-center space-y-4">
          <AlertTriangle className="w-8 h-8 text-[#f3b2b2] mx-auto" />
          <div className="space-y-1.5">
            <h1 className="text-[14px] font-bold text-[#f5f5f5]">
              工作台初始化失败
            </h1>
            <p className="text-[12px] text-[#888888] leading-[1.55]">
              {bootState.message}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void refreshWorkspace()}
            className="ars-btn-primary mx-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>重试连接</span>
          </button>
        </div>
      </div>
    );
  }

  const apiOrigin =
    typeof window !== 'undefined'
      ? window.location.origin
      : `http://localhost:${health?.serverPort ?? 4321}`;

  return (
    <div className="ars-workbench">
      <TopCommandBar
        health={health}
        targets={targets}
        selection={selection}
        onSelectStage={(next) => {
          setSelection(next);
          if (next.kind === 'web') {
            setOverlayReady(false);
          }
        }}
        onDeleteImageTarget={(t) => void handleDeleteImageTarget(t)}
        onDeleteVideoTarget={(t) => void handleDeleteVideoTarget(t)}
        onDeleteAudioTarget={(t) => void handleDeleteAudioTarget(t)}
        onOpenUploadModal={() => setUploadModalOpen(true)}
        onUpdateTargetUrl={handleUpdateTargetUrl}
        annotationMode={annotationMode}
        onChangeMode={handleChangeMode}
        showPins={showPins}
        onTogglePins={handleTogglePins}
        onCopyForAgent={handleCopyForAgent}
        onOpenEmbedModal={() => setEmbedModalOpen(true)}
        proxyReachable={proxyReachable}
        openCount={counts.open}
      />

      <div className="ars-workspace-body">
        {selection.kind === 'web' ? (
          <WebStage
            iframeRef={iframeRef}
            targetUrl={health?.targetUrl ?? null}
            proxyUrl={proxyUrl}
            currentRoute={currentRoute}
            overlayReady={overlayReady}
            proxyReachable={proxyReachable}
            onConfigureTargetUrl={async (url) => {
              await handleUpdateTargetUrl(url);
            }}
            onRefresh={() => {
              setOverlayReady(false);
              setProxyReachable('unknown');
              setIframeReloadKey((k) => k + 1);
              postToOverlay({
                source: 'ars-workbench',
                type: 'ars:refresh',
                payload: {},
              });
              pushToast('info', '正在刷新本地预览');
            }}
            onIframeLoad={() => {
              setProxyReachable((prev) =>
                prev === 'offline' ? 'unknown' : 'online',
              );
            }}
            onIframeError={() => {
              setProxyReachable('offline');
            }}
            reloadKey={iframeReloadKey}
          />
        ) : selection.kind === 'video' ? (
          <VideoReviewStage
            target={activeVideoTarget}
            remarks={remarksState.status === 'ready' ? remarksState.data : []}
            annotationMode={annotationMode}
            showPins={showPins}
            selectedRemarkId={selectedRemarkId}
            focusRequest={videoFocusRequest}
            onSelectRemark={(remark) => setSelectedRemarkId(remark.id)}
            onRemarkCreated={async (remarkId) => {
              setSelectedRemarkId(remarkId);
              await refreshRemarks();
            }}
            onDeleteTarget={(t) => void handleDeleteVideoTarget(t)}
            onOpenLightbox={setLightboxImage}
            onNotify={pushToast}
          />
        ) : selection.kind === 'audio' ? (
          <AudioReviewStage
            target={activeAudioTarget}
            remarks={remarksState.status === 'ready' ? remarksState.data : []}
            annotationMode={annotationMode}
            showPins={showPins}
            selectedRemarkId={selectedRemarkId}
            focusRequest={audioFocusRequest}
            onSelectRemark={(remark) => setSelectedRemarkId(remark.id)}
            onRemarkCreated={async (remarkId) => {
              setSelectedRemarkId(remarkId);
              await refreshRemarks();
            }}
            onDeleteTarget={(t) => void handleDeleteAudioTarget(t)}
            onOpenLightbox={setLightboxImage}
            onNotify={pushToast}
          />
        ) : (
          <ImageCanvasStage
            target={activeImageTarget}
            remarks={remarksState.status === 'ready' ? remarksState.data : []}
            annotationMode={annotationMode}
            showPins={showPins}
            selectedRemarkId={selectedRemarkId}
            focusRequest={imageFocusRequest}
            onSelectRemark={(remark) => setSelectedRemarkId(remark.id)}
            onRemarkCreated={async (remarkId) => {
              setSelectedRemarkId(remarkId);
              await refreshRemarks();
            }}
            onUploadNewImageTarget={async (file) => {
              await handleUploadImageFile(file);
            }}
            onDeleteTarget={(t) => void handleDeleteImageTarget(t)}
            onOpenLightbox={setLightboxImage}
            onNotify={pushToast}
          />
        )}

        <RemarksSidebar
          state={remarksState}
          counts={counts}
          statusFilter={statusFilter}
          onChangeStatusFilter={setStatusFilter}
          scope={scope}
          onChangeScope={(nextScope) => {
            setScope(nextScope);
            pushToast(
              'info',
              nextScope === 'current'
                ? '仅显示当前产物批注'
                : '显示工作区全部批注',
            );
          }}
          activeTargetId={activeTargetId}
          selectedRemarkId={selectedRemarkId}
          busyRemarkIds={busyRemarkIds}
          onSelectRemark={handleSelectRemark}
          onTransitionStatus={(r, status) =>
            void handleTransitionStatus(r, status)
          }
          onDeleteRemark={(r) => void handleDeleteRemark(r)}
          onOpenLightbox={setLightboxImage}
          onRetry={() => void refreshRemarks()}
        />
      </div>

      <LightboxModal
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
      />

      <EmbedScriptModal
        open={embedModalOpen}
        onClose={() => setEmbedModalOpen(false)}
        apiOrigin={apiOrigin}
      />

      <UploadImageTargetModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onUploadFile={handleUploadImageFile}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default App;
