import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Code2,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  FolderGit2,
  Globe,
  Image as ImageIcon,
  Loader2,
  Plus,
  SquareDashedMousePointer,
  Trash2,
} from 'lucide-react';
import type { HealthResponse, TargetRecord } from '@ars/core/types';
import { extractWorkspaceName } from '../lib/labels';
import type { AnnotationMode, StageSelection } from '../types/workbench';
import { Badge } from './ui/Badge';

export interface TopCommandBarProps {
  health: HealthResponse | null;
  targets: TargetRecord[];
  selection: StageSelection;
  onSelectStage: (next: StageSelection) => void;
  onDeleteImageTarget: (target: TargetRecord) => void;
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
  const copyMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setUrlInput(health?.targetUrl ?? '');
  }, [health?.targetUrl]);

  useEffect(() => {
    if (!copyMenuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (
        copyMenuRef.current &&
        !copyMenuRef.current.contains(event.target as Node)
      ) {
        setCopyMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, [copyMenuOpen]);

  const imageTargets = targets.filter((t) => t.kind === 'image');
  const workspaceName = health
    ? extractWorkspaceName(health.workspacePath)
    : 'ARS Workbench';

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
      setTimeout(() => setCopiedJustNow(false), 1800);
    } finally {
      setCopying(false);
    }
  };

  const proxyStatusDot = (() => {
    if (!health?.targetUrl) {
      return { color: 'bg-zinc-500', label: '未配置目标站点' };
    }
    if (proxyReachable === 'offline') {
      return { color: 'bg-rose-400', label: '代理目标不可达' };
    }
    if (health.proxyPort) {
      return {
        color:
          proxyReachable === 'online'
            ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
            : 'bg-amber-400',
        label: `代理端口 :${health.proxyPort}`,
      };
    }
    return { color: 'bg-zinc-500', label: '代理未启用' };
  })();

  return (
    <header className="shrink-0 border-b border-white/10 bg-[#12151E] px-3 py-2 flex flex-col gap-2 z-30">
      {/* Row 1: Workspace + Target Switcher + Primary Actions */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0 flex-1 overflow-x-auto">
          {/* Brand & Workspace badge */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-6 h-6 rounded-md bg-indigo-500 flex items-center justify-center text-[11px] font-bold text-white shadow-sm shadow-indigo-500/40">
              A
            </div>
            <Badge
              variant="neutral"
              size="sm"
              icon={<FolderGit2 className="w-3 h-3 text-indigo-400" />}
              title={health?.workspacePath ?? 'ARS Workspace'}
            >
              <span className="max-w-[140px] truncate font-mono text-[11px]">
                {workspaceName}
              </span>
            </Badge>
          </div>

          <div className="h-4 w-px bg-white/10 shrink-0" />

          {/* Target Switcher Tabs */}
          <nav
            aria-label="标注产物切换"
            className="flex items-center gap-1 min-w-0 overflow-x-auto py-0.5"
          >
            <button
              type="button"
              onClick={() => onSelectStage({ kind: 'web' })}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors shrink-0 ${
                selection.kind === 'web'
                  ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/40'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5 border border-transparent'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Web 预览</span>
            </button>

            {imageTargets.map((target) => {
              const active =
                selection.kind === 'image' && selection.targetId === target.id;
              return (
                <div
                  key={target.id}
                  className={`group inline-flex items-center rounded-md border transition-colors shrink-0 ${
                    active
                      ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/40'
                      : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5 border-transparent'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      onSelectStage({ kind: 'image', targetId: target.id })
                    }
                    title={target.title}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 text-xs font-medium max-w-[160px]"
                  >
                    <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{target.title}</span>
                  </button>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      onDeleteImageTarget(target);
                    }}
                    title={`删除画布 ${target.title}`}
                    aria-label={`删除画布 ${target.title}`}
                    className="pr-1.5 pl-0.5 py-1 text-zinc-500 hover:text-rose-400 opacity-60 group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })}

            <button
              type="button"
              onClick={onOpenUploadModal}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-zinc-300 bg-white/5 hover:bg-white/12 border border-white/10 transition-colors shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-indigo-400" />
              <span>上传/粘贴图片</span>
            </button>
          </nav>
        </div>

        {/* Right Primary Actions: Embed Script + Copy for Agent */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenEmbedModal}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-300 bg-white/5 hover:bg-white/10 border border-white/10 transition-colors"
          >
            <Code2 className="w-3.5 h-3.5 text-zinc-400" />
            <span>1 行接入脚本</span>
          </button>

          <div ref={copyMenuRef} className="relative inline-flex">
            <button
              type="button"
              disabled={copying}
              onClick={() => void handleCopy('bundle')}
              className="inline-flex items-center gap-1.5 pl-3 pr-2.5 py-1.5 rounded-l-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white shadow-sm shadow-indigo-500/30 disabled:opacity-60 transition-colors"
            >
              {copying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : copiedJustNow ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedJustNow ? '已复制' : '复制给 Agent'}</span>
              {openCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full bg-black/25 font-mono text-[10px]">
                  {openCount}
                </span>
              )}
            </button>
            <button
              type="button"
              disabled={copying}
              onClick={() => setCopyMenuOpen((prev) => !prev)}
              aria-label="更多复制选项"
              className="px-1.5 py-1.5 rounded-r-lg bg-indigo-600 hover:bg-indigo-500 text-white border-l border-indigo-400/30 transition-colors"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {copyMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-60 rounded-lg border border-white/15 bg-[#181C26] shadow-2xl shadow-black/70 py-1 z-50 text-xs">
                <button
                  type="button"
                  onClick={() => void handleCopy('bundle')}
                  className="w-full text-left px-3 py-2 hover:bg-white/8 text-zinc-100 flex flex-col gap-0.5"
                >
                  <span className="font-medium">复制完整提示词 + 待处理批注</span>
                  <span className="text-[10px] text-zinc-400">
                    包含 `ars pull` 指令与 Markdown 批注汇总
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy('command')}
                  className="w-full text-left px-3 py-2 hover:bg-white/8 text-zinc-100 flex flex-col gap-0.5"
                >
                  <span className="font-medium">仅复制 CLI 拉取指令</span>
                  <span className="text-[10px] text-zinc-400 font-mono">
                    ars pull --status open --format md
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy('markdown')}
                  className="w-full text-left px-3 py-2 hover:bg-white/8 text-zinc-100 flex flex-col gap-0.5"
                >
                  <span className="font-medium">仅复制原始 Markdown 导出</span>
                  <span className="text-[10px] text-zinc-400">
                    来自 /api/export?format=md&amp;status=open
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Quick Web URL Bar + Annotation Mode Toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        {/* Quick Web URL config input */}
        <form
          onSubmit={(event) => void handleSubmitUrl(event)}
          className="flex items-center gap-2 flex-1 min-w-[260px] max-w-xl"
        >
          <div className="relative flex-1 flex items-center">
            <span
              title={proxyStatusDot.label}
              className={`absolute left-2.5 w-2 h-2 rounded-full ${proxyStatusDot.color}`}
            />
            <input
              type="url"
              value={urlInput}
              onChange={(event) => setUrlInput(event.target.value)}
              placeholder="输入目标开发站点 URL，如 http://localhost:3333"
              className="w-full pl-7 pr-24 py-1 rounded-lg bg-[#0B0D12] border border-white/10 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-indigo-500"
            />
            <span className="absolute right-2 text-[10px] font-mono text-zinc-500 pointer-events-none">
              {health?.proxyPort ? `:${health.proxyPort}` : '无代理'}
            </span>
          </div>
          <button
            type="submit"
            disabled={savingUrl}
            className="px-2.5 py-1 rounded-lg text-xs font-medium bg-white/8 hover:bg-white/15 text-zinc-200 border border-white/10 disabled:opacity-50 transition-colors shrink-0"
          >
            {savingUrl ? '应用中...' : '应用目标'}
          </button>
        </form>

        {/* Annotation mode toolbar */}
        <div className="flex items-center gap-1.5">
          <div className="inline-flex items-center rounded-lg bg-[#0B0D12] border border-white/10 p-0.5">
            <button
              type="button"
              onClick={() =>
                onChangeMode(annotationMode === 'element' ? 'off' : 'element')
              }
              title={
                selection.kind === 'web'
                  ? '点选页面元素 (快捷键 C)'
                  : '点击图片打点 (快捷键 C)'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                annotationMode === 'element'
                  ? 'bg-indigo-500 text-white shadow-xs'
                  : 'text-zinc-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>点选</span>
              <kbd className="px-1 py-0.2 rounded bg-black/30 text-[10px] font-mono opacity-80">
                C
              </kbd>
            </button>

            <button
              type="button"
              onClick={() =>
                onChangeMode(annotationMode === 'region' ? 'off' : 'region')
              }
              title="框选区域 (快捷键 R)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                annotationMode === 'region'
                  ? 'bg-indigo-500 text-white shadow-xs'
                  : 'text-zinc-300 hover:text-white hover:bg-white/5'
              }`}
            >
              <SquareDashedMousePointer className="w-3.5 h-3.5" />
              <span>框选</span>
              <kbd className="px-1 py-0.2 rounded bg-black/30 text-[10px] font-mono opacity-80">
                R
              </kbd>
            </button>
          </div>

          <button
            type="button"
            onClick={onTogglePins}
            title="显隐钉标 (快捷键 H)"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
              showPins
                ? 'bg-white/8 text-zinc-100 border-white/15 hover:bg-white/12'
                : 'bg-[#0B0D12] text-zinc-500 border-white/10 hover:text-zinc-300'
            }`}
          >
            {showPins ? (
              <Eye className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span>钉标</span>
            <kbd className="px-1 py-0.2 rounded bg-black/30 text-[10px] font-mono opacity-80">
              H
            </kbd>
          </button>
        </div>
      </div>
    </header>
  );
}
