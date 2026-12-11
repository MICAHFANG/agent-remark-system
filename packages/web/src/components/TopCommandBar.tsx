import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Check,
  ChevronDown,
  Film,
  Image as ImageIcon,
  Loader2,
  Trash2,
} from 'lucide-react';
import type { HealthResponse, TargetRecord } from '@ars/core/types';
import {
  extractWorkspaceName,
  formatPortReadout,
  formatVideoDurationShort,
} from '../lib/labels';
import type { AnnotationMode, StageSelection } from '../types/workbench';

export interface TopCommandBarProps {
  health: HealthResponse | null;
  targets: TargetRecord[];
  selection: StageSelection;
  onSelectStage: (next: StageSelection) => void;
  onDeleteImageTarget: (target: TargetRecord) => void;
  onDeleteVideoTarget: (target: TargetRecord) => void;
  onDeleteAudioTarget: (target: TargetRecord) => void;
  onOpenUploadModal: () => void;
  onUpdateTargetUrl: (nextUrl: string | null) => Promise<void>;
  annotationMode: AnnotationMode;
  onChangeMode: (mode: AnnotationMode) => void;
  showPins: boolean;
  onTogglePins: () => void;
  onCopyForAgent: (mode: 'bundle' | 'command' | 'markdown') => Promise<void>;
  onOpenEmbedModal: () => void;
  proxyReachable: 'unknown' | 'online' | 'offline';
  openCount: number;
}

export function TopCommandBar({
  health,
  targets,
  selection,
  onSelectStage,
  onDeleteImageTarget,
  onDeleteVideoTarget,
  onDeleteAudioTarget,
  onOpenUploadModal,
  onUpdateTargetUrl,
  annotationMode,
  onChangeMode,
  showPins,
  onTogglePins,
  onCopyForAgent,
  onOpenEmbedModal,
  proxyReachable,
  openCount,
}: TopCommandBarProps) {
  const [urlInput, setUrlInput] = useState(health?.targetUrl ?? '');
  const [savingUrl, setSavingUrl] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copiedJustNow, setCopiedJustNow] = useState(false);
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  const [designMenuOpen, setDesignMenuOpen] = useState(false);
  const [videoMenuOpen, setVideoMenuOpen] = useState(false);
  const [audioMenuOpen, setAudioMenuOpen] = useState(false);
  const copyMenuRef = useRef<HTMLDivElement | null>(null);
  const designMenuRef = useRef<HTMLDivElement | null>(null);
  const videoMenuRef = useRef<HTMLDivElement | null>(null);
  const audioMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setUrlInput(health?.targetUrl ?? '');
  }, [health?.targetUrl]);

  useEffect(() => {
    if (!copyMenuOpen && !designMenuOpen && !videoMenuOpen && !audioMenuOpen) {
      return;
    }
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        copyMenuOpen &&
        copyMenuRef.current &&
        !copyMenuRef.current.contains(target)
      ) {
        setCopyMenuOpen(false);
      }
      if (
        designMenuOpen &&
        designMenuRef.current &&
        !designMenuRef.current.contains(target)
      ) {
        setDesignMenuOpen(false);
      }
      if (
        videoMenuOpen &&
        videoMenuRef.current &&
        !videoMenuRef.current.contains(target)
      ) {
        setVideoMenuOpen(false);
      }
      if (
        audioMenuOpen &&
        audioMenuRef.current &&
        !audioMenuRef.current.contains(target)
      ) {
        setAudioMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [copyMenuOpen, designMenuOpen, videoMenuOpen, audioMenuOpen]);

  const imageTargets = targets.filter((t) => t.kind === 'image');
  const videoTargets = targets.filter((t) => t.kind === 'video');
  const audioTargets = targets.filter((t) => t.kind === 'audio');
  const workspaceName = health
    ? extractWorkspaceName(health.workspacePath)
    : '未命名工作区';
  const portReadout = formatPortReadout(health?.targetUrl, health?.proxyPort);
  const urlDirty = urlInput.trim() !== (health?.targetUrl ?? '').trim();

  const handleSubmitUrl = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = urlInput.trim();
    setSavingUrl(true);
    try {
      await onUpdateTargetUrl(trimmed ? trimmed : null);
    } finally {
      setSavingUrl(false);
    }
  };

  const handleCopy = async (mode: 'bundle' | 'command' | 'markdown') => {
    setCopyMenuOpen(false);
    setCopying(true);
    try {
      await onCopyForAgent(mode);
      setCopiedJustNow(true);
      window.setTimeout(() => setCopiedJustNow(false), 1800);
    } finally {
      setCopying(false);
    }
  };

  const proxyStatus = (() => {
    if (!health?.targetUrl) {
      return {
        dotClass: 'bg-[#777777]',
        title: '未配置目标站点',
      };
    }
    if (proxyReachable === 'offline') {
      return {
        dotClass: 'bg-[#b85c5c] shadow-[0_0_0_2px_rgba(184,92,92,0.28)]',
        title: '本地代理不可达',
      };
    }
    if (health.proxyPort) {
      return {
        dotClass:
          proxyReachable === 'online'
            ? 'bg-[#16884c] shadow-[0_0_0_2px_rgba(22,136,76,0.25)]'
            : 'bg-[#888888]',
        title:
          proxyReachable === 'online'
            ? `本地代理在线 (:${health.proxyPort})`
            : `等待本地代理响应 (:${health.proxyPort})`,
      };
    }
    return {
      dotClass: 'bg-[#777777]',
      title: '代理未启用',
    };
  })();

  const activeImageTarget =
    selection.kind === 'image'
      ? imageTargets.find((t) => t.id === selection.targetId) ?? null
      : null;

  const activeVideoTarget =
    selection.kind === 'video'
      ? videoTargets.find((t) => t.id === selection.targetId) ?? null
      : null;

  const activeAudioTarget =
    selection.kind === 'audio'
      ? audioTargets.find((t) => t.id === selection.targetId) ?? null
      : null;

  const elementToolLabel =
    selection.kind === 'audio'
      ? '波形打点'
      : selection.kind === 'video'
        ? '画面打点'
        : '点选元素';
  const elementToolTitle =
    selection.kind === 'audio'
      ? '波形打点 (快捷键 C)'
      : selection.kind === 'video'
        ? '画面打点 (快捷键 C)'
        : selection.kind === 'image'
          ? '图片打点 (快捷键 C)'
          : '点选元素 (快捷键 C)';
  const regionToolLabel =
    selection.kind === 'audio'
      ? '框选区间'
      : selection.kind === 'video'
        ? '框选画面'
        : '框选区域';
  const regionToolTitle =
    selection.kind === 'audio'
      ? '框选区间 (快捷键 R)'
      : selection.kind === 'video'
        ? '框选画面 (快捷键 R)'
        : '框选区域 (快捷键 R)';

  return (
    <header className="h-[54px] flex items-center justify-between gap-2 min-[1440px]:gap-3.5 px-3 min-[1440px]:px-[18px] bg-[#111111] border-b border-[#222222] z-30 min-w-0">
      {/* Left: Brand Mark + Divider + Workspace Badge */}
      <div className="flex items-center gap-2 min-w-0 shrink-0">
        <div className="flex items-center gap-2 text-[14px] min-[1440px]:text-[15px] font-bold tracking-[-0.02em] text-[#f5f5f5] whitespace-nowrap">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            aria-hidden="true"
            className="shrink-0"
          >
            <path
              fill="#f5f5f5"
              fillRule="evenodd"
              d="M3 3h18v18H3V3zm9 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10z"
            />
          </svg>
          <span className="hidden min-[1360px]:inline">ARS 批注工作台</span>
          <span className="min-[1360px]:hidden">ARS</span>
        </div>

        <div className="w-px h-4 bg-[#333333] hidden 2xl:block shrink-0" />

        <div
          title={health?.workspacePath ?? '当前工作区'}
          className="hidden 2xl:inline-flex items-center gap-1.5 px-2 py-1 bg-[#252525] border border-[#333333] rounded-[4px] text-[12px] text-[#f5f5f5] whitespace-nowrap max-w-[160px]"
        >
          <span className="text-[#888888] text-[11px] shrink-0">工作区</span>
          <span className="truncate">{workspaceName}</span>
        </div>
      </div>

      {/* Center: Artifact Switcher + Address Bar + Tool Switcher */}
      <div className="flex items-center justify-center gap-2 min-[1400px]:gap-2.5 flex-1 min-w-0">
        {/* Artifact Switcher */}
        <div
          className="ars-segmented shrink-0"
          role="tablist"
          aria-label="产物切换"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selection.kind === 'web'}
            onClick={() => {
              setDesignMenuOpen(false);
              setVideoMenuOpen(false);
              setAudioMenuOpen(false);
              onSelectStage({ kind: 'web' });
            }}
            className={`ars-seg-btn !px-1.5 min-[1440px]:!px-2.5 ${selection.kind === 'web' ? 'active' : ''}`}
          >
            网页预览
          </button>

          <div ref={designMenuRef} className="relative">
            <button
              type="button"
              role="tab"
              aria-selected={selection.kind === 'image'}
              onClick={() => {
                setVideoMenuOpen(false);
                setAudioMenuOpen(false);
                if (imageTargets.length === 0) {
                  onSelectStage({ kind: 'image', targetId: '' });
                  setDesignMenuOpen(false);
                } else {
                  setDesignMenuOpen((prev) => !prev);
                }
              }}
              title={
                activeImageTarget
                  ? `当前设计图：${activeImageTarget.title}`
                  : '查看已上传设计图列表'
              }
              className={`ars-seg-btn !px-1.5 min-[1440px]:!px-2.5 ${selection.kind === 'image' ? 'active' : ''}`}
            >
              <span className="max-w-[70px] min-[1440px]:max-w-[84px] truncate">
                {activeImageTarget ? activeImageTarget.title : '设计图列表'}
              </span>
              {imageTargets.length > 0 && (
                <span className="text-[10px] text-[#777777] ars-font-dot">
                  {imageTargets.length}
                </span>
              )}
              {imageTargets.length > 0 && (
                <ChevronDown className="w-3 h-3 text-[#888888]" />
              )}
            </button>

            {designMenuOpen && imageTargets.length > 0 && (
              <div className="absolute left-0 top-full mt-1.5 w-[248px] rounded-[8px] border border-[#555555] bg-[#111111] py-1 z-50 ars-popover-in">
                <div className="px-2.5 py-1.5 border-b border-[#222222] text-[10px] text-[#888888] flex items-center justify-between">
                  <span>静态设计图产物</span>
                  <span className="ars-font-dot text-[#777777]">
                    {imageTargets.length} 张
                  </span>
                </div>
                <div className="max-h-[240px] overflow-y-auto py-1">
                  {imageTargets.map((target) => {
                    const active =
                      selection.kind === 'image' &&
                      selection.targetId === target.id;
                    return (
                      <div
                        key={target.id}
                        className={`group flex items-center justify-between gap-1 px-2 py-1 mx-1 rounded-[4px] transition-colors ${
                          active
                            ? 'bg-[#252525] text-[#ffffff]'
                            : 'text-[#f5f5f5] hover:bg-[#252525]/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectStage({ kind: 'image', targetId: target.id });
                            setDesignMenuOpen(false);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left py-0.5 text-[12px]"
                        >
                          <ImageIcon className="w-3.5 h-3.5 text-[#888888] shrink-0" />
                          <span className="truncate">{target.title}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onDeleteImageTarget(target);
                          }}
                          title={`删除设计图 ${target.title}`}
                          aria-label={`删除设计图 ${target.title}`}
                          className="p-1 rounded-[3px] text-[#777777] hover:text-[#f3b2b2] transition-colors shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenUploadModal}
            title="上传或粘贴静态设计图"
            aria-label="上传或粘贴静态设计图"
            className="ars-seg-btn !px-1.5 min-[1440px]:!px-2.5"
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 19V5" />
              <polyline points="5 12 12 5 19 12" />
            </svg>
            <span className="hidden 2xl:inline">上传/粘贴设计图</span>
            <span className="hidden min-[1440px]:inline 2xl:hidden">上传设计图</span>
            <span className="min-[1440px]:hidden">上传</span>
          </button>

          <div ref={videoMenuRef} className="relative">
            <button
              type="button"
              role="tab"
              aria-selected={selection.kind === 'video'}
              onClick={() => {
                setDesignMenuOpen(false);
                setAudioMenuOpen(false);
                if (videoTargets.length === 0) {
                  onSelectStage({ kind: 'video', targetId: '' });
                  setVideoMenuOpen(false);
                } else if (selection.kind !== 'video') {
                  onSelectStage({ kind: 'video', targetId: videoTargets[0]!.id });
                  setVideoMenuOpen(false);
                } else {
                  setVideoMenuOpen((prev) => !prev);
                }
              }}
              title={
                activeVideoTarget
                  ? `当前视频：${activeVideoTarget.title}`
                  : '查看已导入视频列表'
              }
              className={`ars-seg-btn !px-1.5 min-[1440px]:!px-2.5 ${selection.kind === 'video' ? 'active' : ''}`}
            >
              <Film className="w-3.5 h-3.5 shrink-0 text-[#888888]" />
              <span className="max-w-[70px] min-[1440px]:max-w-[92px] truncate">
                {activeVideoTarget ? activeVideoTarget.title : '视频列表'}
              </span>
              {videoTargets.length > 0 && (
                <span className="text-[10px] text-[#777777] ars-font-dot">
                  {videoTargets.length}
                </span>
              )}
              {videoTargets.length > 0 && (
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label="展开视频列表"
                  onClick={(event) => {
                    event.stopPropagation();
                    setDesignMenuOpen(false);
                    setAudioMenuOpen(false);
                    setVideoMenuOpen((prev) => !prev);
                  }}
                  className="inline-flex items-center"
                >
                  <ChevronDown className="w-3 h-3 text-[#888888]" />
                </span>
              )}
            </button>

            {videoMenuOpen && videoTargets.length > 0 && (
              <div className="absolute left-0 top-full mt-1.5 w-[276px] rounded-[8px] border border-[#555555] bg-[#111111] py-1 z-50 ars-popover-in">
                <div className="px-2.5 py-1.5 border-b border-[#222222] text-[10px] text-[#888888] flex items-center justify-between">
                  <span>视频审阅产物</span>
                  <span className="ars-font-dot text-[#777777]">
                    {videoTargets.length} 条
                  </span>
                </div>
                <div className="max-h-[260px] overflow-y-auto py-1">
                  {videoTargets.map((target) => {
                    const active =
                      selection.kind === 'video' &&
                      selection.targetId === target.id;
                    const durationText =
                      target.meta?.kind === 'video' && target.meta.durationMs != null
                        ? formatVideoDurationShort(target.meta.durationMs)
                        : null;
                    return (
                      <div
                        key={target.id}
                        className={`group flex items-center justify-between gap-1 px-2 py-1 mx-1 rounded-[4px] transition-colors ${
                          active
                            ? 'bg-[#252525] text-[#ffffff]'
                            : 'text-[#f5f5f5] hover:bg-[#252525]/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectStage({ kind: 'video', targetId: target.id });
                            setVideoMenuOpen(false);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left py-0.5 text-[12px]"
                        >
                          <Film className="w-3.5 h-3.5 text-[#888888] shrink-0" />
                          <span className="truncate flex-1">{target.title}</span>
                          {durationText && (
                            <span className="ars-font-dot text-[10px] text-[#777777] shrink-0">
                              {durationText}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onDeleteVideoTarget(target);
                          }}
                          title={`删除视频 ${target.title}`}
                          aria-label={`删除视频 ${target.title}`}
                          className="p-1 rounded-[3px] text-[#777777] hover:text-[#f3b2b2] transition-colors shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div ref={audioMenuRef} className="relative">
            <button
              type="button"
              role="tab"
              aria-selected={selection.kind === 'audio'}
              onClick={() => {
                setDesignMenuOpen(false);
                setVideoMenuOpen(false);
                if (audioTargets.length === 0) {
                  onSelectStage({ kind: 'audio', targetId: '' });
                  setAudioMenuOpen(false);
                } else if (selection.kind !== 'audio') {
                  onSelectStage({ kind: 'audio', targetId: audioTargets[0]!.id });
                  setAudioMenuOpen(false);
                } else {
                  setAudioMenuOpen((prev) => !prev);
                }
              }}
              title={
                activeAudioTarget
                  ? `当前音频：${activeAudioTarget.title}`
                  : '查看已导入音频列表'
              }
              className={`ars-seg-btn !px-1.5 min-[1440px]:!px-2.5 ${selection.kind === 'audio' ? 'active' : ''}`}
            >
              <AudioLines className="w-3.5 h-3.5 shrink-0 text-[#888888]" />
              <span className="max-w-[70px] min-[1440px]:max-w-[92px] truncate">
                {activeAudioTarget ? activeAudioTarget.title : '音频列表'}
              </span>
              {audioTargets.length > 0 && (
                <span className="text-[10px] text-[#777777] ars-font-dot">
                  {audioTargets.length}
                </span>
              )}
              {audioTargets.length > 0 && (
                <span
                  role="button"
                  tabIndex={-1}
                  aria-label="展开音频列表"
                  onClick={(event) => {
                    event.stopPropagation();
                    setDesignMenuOpen(false);
                    setVideoMenuOpen(false);
                    setAudioMenuOpen((prev) => !prev);
                  }}
                  className="inline-flex items-center"
                >
                  <ChevronDown className="w-3 h-3 text-[#888888]" />
                </span>
              )}
            </button>

            {audioMenuOpen && audioTargets.length > 0 && (
              <div className="absolute left-0 top-full mt-1.5 w-[276px] rounded-[8px] border border-[#555555] bg-[#111111] py-1 z-50 ars-popover-in">
                <div className="px-2.5 py-1.5 border-b border-[#222222] text-[10px] text-[#888888] flex items-center justify-between">
                  <span>音频审阅产物</span>
                  <span className="ars-font-dot text-[#777777]">
                    {audioTargets.length} 条
                  </span>
                </div>
                <div className="max-h-[260px] overflow-y-auto py-1">
                  {audioTargets.map((target) => {
                    const active =
                      selection.kind === 'audio' &&
                      selection.targetId === target.id;
                    const durationText =
                      target.meta?.kind === 'audio' && target.meta.durationMs != null
                        ? formatVideoDurationShort(target.meta.durationMs)
                        : null;
                    return (
                      <div
                        key={target.id}
                        className={`group flex items-center justify-between gap-1 px-2 py-1 mx-1 rounded-[4px] transition-colors ${
                          active
                            ? 'bg-[#252525] text-[#ffffff]'
                            : 'text-[#f5f5f5] hover:bg-[#252525]/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectStage({ kind: 'audio', targetId: target.id });
                            setAudioMenuOpen(false);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left py-0.5 text-[12px]"
                        >
                          <AudioLines className="w-3.5 h-3.5 text-[#888888] shrink-0" />
                          <span className="truncate flex-1">{target.title}</span>
                          {durationText && (
                            <span className="ars-font-dot text-[10px] text-[#777777] shrink-0">
                              {durationText}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onDeleteAudioTarget(target);
                          }}
                          title={`删除音频 ${target.title}`}
                          aria-label={`删除音频 ${target.title}`}
                          className="p-1 rounded-[3px] text-[#777777] hover:text-[#f3b2b2] transition-colors shrink-0"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Target URL Address Bar & Live Proxy Status */}
        <form
          onSubmit={(event) => void handleSubmitUrl(event)}
          className="flex items-center gap-1.5 min-[1440px]:gap-2 bg-[#252525] border border-[#333333] focus-within:border-[#555555] rounded-[5px] px-2 py-[3px] h-[32px] min-w-[110px] max-w-[260px] flex-1 transition-colors"
        >
          <div
            className="inline-flex items-center gap-1.5 pr-1.5 min-[1440px]:pr-2 border-r border-[#333333] shrink-0"
            title={proxyStatus.title}
          >
            <span
              className={`w-[7px] h-[7px] rounded-full shrink-0 ${proxyStatus.dotClass}`}
            />
            <span className="ars-font-dot text-[11px] min-[1440px]:text-[12px] tracking-[0.6px] text-[#f5f5f5] leading-none hidden min-[1340px]:inline">
              {portReadout}
            </span>
          </div>

          <input
            type="text"
            value={urlInput}
            onChange={(event) => setUrlInput(event.target.value)}
            placeholder="http://localhost:3333"
            aria-label="目标站点地址"
            className="flex-1 min-w-0 bg-transparent text-[12px] text-[#f5f5f5] placeholder:text-[#777777] focus:outline-none"
          />

          {(savingUrl || urlDirty) && (
            <button
              type="submit"
              disabled={savingUrl}
              title="应用目标站点地址 (回车)"
              className="px-1.5 py-0.5 rounded-[3px] bg-[#050505] border border-[#555555] hover:border-[#f5f5f5] text-[10px] text-[#f5f5f5] shrink-0 transition-colors"
            >
              {savingUrl ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                '应用'
              )}
            </button>
          )}
        </form>

        {/* Annotation Tool Switcher */}
        <div
          className="ars-segmented shrink-0"
          role="toolbar"
          aria-label="标注工具"
        >
          <button
            type="button"
            onClick={() => onChangeMode('off')}
            title="浏览模式 (快捷键 Esc)"
            className={`ars-seg-btn !px-1.5 min-[1440px]:!px-2.5 ${annotationMode === 'off' ? 'active' : ''}`}
          >
            浏览
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeMode(annotationMode === 'element' ? 'off' : 'element')
            }
            title={elementToolTitle}
            className={`ars-seg-btn !px-1.5 min-[1440px]:!px-2.5 ${annotationMode === 'element' ? 'active' : ''}`}
          >
            <span>{elementToolLabel}</span>
            <span className="ars-kbd hidden min-[1480px]:inline">C</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onChangeMode(annotationMode === 'region' ? 'off' : 'region')
            }
            title={regionToolTitle}
            className={`ars-seg-btn !px-1.5 min-[1440px]:!px-2.5 ${annotationMode === 'region' ? 'active' : ''}`}
          >
            <span>{regionToolLabel}</span>
            <span className="ars-kbd hidden min-[1480px]:inline">R</span>
          </button>

          <button
            type="button"
            onClick={onTogglePins}
            title={showPins ? '隐藏画布钉标 (快捷键 H)' : '显示画布钉标 (快捷键 H)'}
            className={`ars-seg-btn !px-1.5 min-[1440px]:!px-2.5 ${!showPins ? 'active' : ''}`}
          >
            <span>显隐钉标</span>
            <span className="ars-kbd hidden min-[1480px]:inline">H</span>
          </button>
        </div>
      </div>

      {/* Right: Embed Script & Copy for Agent */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenEmbedModal}
          className="ars-btn-secondary"
        >
          接入脚本
        </button>

        <div ref={copyMenuRef} className="relative inline-flex">
          <button
            type="button"
            disabled={copying}
            onClick={() => void handleCopy('bundle')}
            className="ars-btn-primary rounded-r-none border-r-0"
          >
            {copying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : copiedJustNow ? (
              <Check className="w-3.5 h-3.5 text-[#6cc794]" />
            ) : null}
            <span>{copiedJustNow ? '已复制给 Agent' : '一把复制给 Agent'}</span>
            {openCount > 0 && !copiedJustNow && (
              <span className="px-1.5 py-[1px] rounded-[10px] bg-[#252525] border border-[#555555] text-[10px] text-[#f5f5f5] leading-tight">
                {openCount}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={copying}
            onClick={() => setCopyMenuOpen((prev) => !prev)}
            aria-label="更多复制方式"
            title="更多复制方式"
            className="h-[32px] px-1.5 bg-[#050505] hover:bg-[#252525] border border-[#f5f5f5] border-l-[#333333] rounded-r-[3px] text-[#f5f5f5] flex items-center justify-center transition-colors disabled:opacity-55"
          >
            <ChevronDown className="w-3.5 h-3.5" />
          </button>

          {copyMenuOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-[264px] rounded-[8px] border border-[#555555] bg-[#111111] py-1 z-50 ars-popover-in">
              <button
                type="button"
                onClick={() => void handleCopy('bundle')}
                className="w-full text-left px-3 py-2 hover:bg-[#252525] text-[#f5f5f5] flex flex-col gap-0.5 transition-colors"
              >
                <span className="text-[12px] font-medium">
                  一把复制提示词 + 待处理批注
                </span>
                <span className="text-[10px] text-[#888888]">
                  包含 ars pull 指令与结构化 Markdown 汇总
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopy('command')}
                className="w-full text-left px-3 py-2 hover:bg-[#252525] text-[#f5f5f5] flex flex-col gap-0.5 transition-colors"
              >
                <span className="text-[12px] font-medium">
                  仅复制 CLI 拉取指令
                </span>
                <span className="text-[10px] text-[#888888] font-mono">
                  ars pull --status open --format md
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleCopy('markdown')}
                className="w-full text-left px-3 py-2 hover:bg-[#252525] text-[#f5f5f5] flex flex-col gap-0.5 transition-colors"
              >
                <span className="text-[12px] font-medium">
                  仅复制原始 Markdown 导出
                </span>
                <span className="text-[10px] text-[#888888]">
                  导出当前所有待处理批注与定位信息
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
