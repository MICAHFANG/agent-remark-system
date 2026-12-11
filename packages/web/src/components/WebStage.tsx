import { useEffect, useState, type RefObject } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  Loader2,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { VIEWPORT_PRESETS } from '../lib/labels';
import type { ViewportPreset } from '../types/workbench';
import { Badge } from './ui/Badge';

export interface WebStageProps {
  iframeRef: RefObject<HTMLIFrameElement | null>;
  targetUrl: string | null;
  proxyUrl: string | null;
  currentRoute: string;
  overlayReady: boolean;
  proxyReachable: 'unknown' | 'online' | 'offline';
  onConfigureTargetUrl: (url: string) => Promise<void>;
  onRefresh: () => void;
  onIframeLoad: () => void;
  onIframeError: () => void;
  reloadKey: number;
}

const PRESET_ICON: Record<ViewportPreset, typeof Monitor> = {
  desktop: Monitor,
  tablet: Tablet,
  mobile: Smartphone,
};

export function WebStage({
  iframeRef,
  targetUrl,
  proxyUrl,
  currentRoute,
  overlayReady,
  proxyReachable,
  onConfigureTargetUrl,
  onRefresh,
  onIframeLoad,
  onIframeError,
  reloadKey,
}: WebStageProps) {
  const [viewport, setViewport] = useState<ViewportPreset>('desktop');
  const [quickUrl, setQuickUrl] = useState('http://localhost:3333');
  const [submitting, setSubmitting] = useState(false);
  const [iframeLoading, setIframeLoading] = useState(false);

  useEffect(() => {
    if (proxyUrl) {
      setIframeLoading(true);
    }
  }, [proxyUrl, reloadKey]);

  const activePreset = VIEWPORT_PRESETS.find((p) => p.id === viewport);

  // Empty state: targetUrl not configured yet
  if (!targetUrl) {
    return (
      <div className="flex-1 ars-canvas-grid flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-white/10 bg-[#141720]/95 p-6 shadow-2xl shadow-black/60 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300">
            <Globe className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-sm font-semibold text-zinc-100">
              尚未配置 Web 预览目标地址
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              输入正在本地运行的开发服务器地址，ARS 将通过独立代理端口自动注入 Shadow DOM 批注浮层，无需修改目标项目代码。
            </p>
          </div>
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (!quickUrl.trim()) return;
              setSubmitting(true);
              try {
                await onConfigureTargetUrl(quickUrl.trim());
              } finally {
                setSubmitting(false);
              }
            }}
            className="flex flex-col gap-2"
          >
            <input
              type="url"
              value={quickUrl}
              onChange={(event) => setQuickUrl(event.target.value)}
              placeholder="http://localhost:3333"
              required
              className="w-full px-3 py-2 rounded-lg bg-[#0B0D12] border border-white/10 text-xs font-mono text-zinc-100 focus:outline-none focus:border-indigo-500"
            />
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white disabled:opacity-60 transition-colors"
            >
              {submitting ? '正在连接...' : '启动代理预览'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Error state: proxy disabled or missing
  if (!proxyUrl) {
    return (
      <div className="flex-1 ars-canvas-grid flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-rose-500/30 bg-[#141720] p-6 text-center space-y-3">
          <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
          <h2 className="text-sm font-semibold text-zinc-100">
            反向代理服务未启用
          </h2>
          <p className="text-xs text-zinc-400 leading-relaxed">
            健康检查未返回可用的代理端口，请确认已通过{' '}
            <code className="font-mono px-1 py-0.5 rounded bg-white/10 text-zinc-200">
              ars serve
            </code>{' '}
            启动服务，或使用右上角「1 行接入脚本」。
          </p>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-zinc-100"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>重试连接</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-[#0B0D12]">
      {/* Web Stage Sub-toolbar */}
      <div className="shrink-0 px-3 py-1.5 border-b border-white/8 bg-[#10131B] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {/* Viewport presets */}
          <div className="inline-flex items-center rounded-md bg-black/40 border border-white/8 p-0.5">
            {VIEWPORT_PRESETS.map((preset) => {
              const Icon = PRESET_ICON[preset.id];
              const active = viewport === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setViewport(preset.id)}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-white/12 text-zinc-100'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>

          <Badge variant="code" size="xs" title={`当前路由: ${currentRoute}`}>
            {currentRoute || '/'}
          </Badge>

          <Badge
            variant={overlayReady ? 'resolved' : 'neutral'}
            size="xs"
            dot
          >
            {overlayReady ? '浮层已同步' : '等待浮层'}
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          {iframeLoading && (
            <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
          )}
          <button
            type="button"
            onClick={onRefresh}
            title="刷新预览"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:text-white hover:bg-white/8 transition-colors"
          >
            <RefreshCw className="w-3 h-3" />
            <span>刷新</span>
          </button>
          <a
            href={proxyUrl}
            target="_blank"
            rel="noreferrer"
            title="在新标签页打开代理地址"
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] text-zinc-300 hover:text-white hover:bg-white/8 transition-colors"
          >
            <ExternalLink className="w-3 h-3" />
            <span>新窗打开</span>
          </a>
        </div>
      </div>

      {/* Offline / Proxy Error Banner */}
      {proxyReachable === 'offline' && (
        <div className="shrink-0 px-3 py-2 bg-rose-950/70 border-b border-rose-500/30 flex items-center justify-between gap-3 text-xs text-rose-100">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="truncate">
              代理无法连接到目标地址 <code className="font-mono">{targetUrl}</code>，请确认开发服务器已启动。
            </span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 px-2.5 py-1 rounded bg-rose-500/25 hover:bg-rose-500/40 text-rose-100 font-medium transition-colors"
          >
            重试
          </button>
        </div>
      )}

      {/* Iframe Container */}
      <div className="flex-1 min-h-0 ars-canvas-grid overflow-auto flex justify-center p-0 sm:p-2">
        <div
          style={
            activePreset?.widthPx
              ? { width: `${activePreset.widthPx}px` }
              : undefined
          }
          className={`relative bg-white transition-all duration-200 overflow-hidden ${
            activePreset?.widthPx
              ? 'h-full rounded-xl border border-white/15 shadow-2xl shadow-black/70 shrink-0'
              : 'w-full h-full rounded-lg border border-white/10'
          }`}
        >
          <iframe
            ref={iframeRef}
            key={`${proxyUrl}:${reloadKey}`}
            src={proxyUrl}
            title="ARS Web Proxy Preview"
            onLoad={() => {
              setIframeLoading(false);
              onIframeLoad();
            }}
            onError={() => {
              setIframeLoading(false);
              onIframeError();
            }}
            className="w-full h-full border-0 bg-white"
          />
        </div>
      </div>
    </div>
  );
}
