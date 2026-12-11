import { useEffect, useState, type RefObject } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { formatBrowserUrlHint, VIEWPORT_PRESETS } from '../lib/labels';
import type { ViewportPreset } from '../types/workbench';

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
  const browserUrlHint = formatBrowserUrlHint(targetUrl, currentRoute);

  // Empty state: targetUrl not configured yet
  if (!targetUrl) {
    return (
      <main className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222]">
        <div className="flex-1 ars-canvas-grid flex items-center justify-center p-6">
          <div className="max-w-[420px] w-full rounded-[10px] border border-[#555555] bg-[#111111] p-6 text-center space-y-4">
            <div className="w-11 h-11 mx-auto rounded-[8px] bg-[#252525] border border-[#333333] flex items-center justify-center text-[#f5f5f5]">
              <Globe className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-[14px] font-bold text-[#f5f5f5]">
                尚未配置网页预览目标地址
              </h2>
              <p className="text-[12px] text-[#888888] leading-[1.55]">
                输入本地开发服务器地址，ARS 将通过独立代理端口自动注入隔离批注浮层，无需修改目标项目源码。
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
              className="flex flex-col gap-2.5"
            >
              <input
                type="url"
                value={quickUrl}
                onChange={(event) => setQuickUrl(event.target.value)}
                placeholder="http://localhost:3333"
                required
                className="w-full px-3 py-2 rounded-[4px] bg-[#252525] border border-[#555555] text-[12px] text-[#f5f5f5] placeholder:text-[#777777] focus:outline-none focus:border-[#f5f5f5] transition-colors"
              />
              <button
                type="submit"
                disabled={submitting}
                className="ars-btn-primary w-full"
              >
                {submitting ? '正在连接...' : '启动代理预览'}
              </button>
            </form>
          </div>
        </div>
      </main>
    );
  }

  // Error state: proxy disabled or missing
  if (!proxyUrl) {
    return (
      <main className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222]">
        <div className="flex-1 ars-canvas-grid flex items-center justify-center p-6">
          <div className="max-w-[420px] w-full rounded-[10px] border border-[#b85c5c] bg-[#111111] p-6 text-center space-y-3.5">
            <AlertTriangle className="w-7 h-7 text-[#f3b2b2] mx-auto" />
            <h2 className="text-[14px] font-bold text-[#f5f5f5]">
              反向代理服务未启用
            </h2>
            <p className="text-[12px] text-[#888888] leading-[1.55]">
              当前服务未返回可用代理端口，请确认已通过{' '}
              <code className="font-mono px-1.5 py-0.5 rounded-[3px] bg-[#252525] border border-[#333333] text-[#f5f5f5] text-[11px]">
                ars serve
              </code>{' '}
              启动，或点击右上角「接入脚本」手动引入。
            </p>
            <button
              type="button"
              onClick={onRefresh}
              className="ars-btn-secondary mx-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>重试连接</span>
            </button>
          </div>
        </div>
      </main>
    );
  }

  const frameWidthStyle =
    activePreset?.widthPx != null
      ? { maxWidth: `${activePreset.widthPx}px` }
      : { maxWidth: '1280px' };

  return (
    <main className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222]">
      {/* 40px Viewport Bar */}
      <div className="h-[40px] shrink-0 px-[18px] bg-[#111111] border-b border-[#222222] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="ars-route-pill" title={`当前路由：${currentRoute || '/'}`}>
            <span className="text-[#888888] text-[11px] shrink-0">当前路由</span>
            <span className="truncate">{currentRoute || '/'}</span>
          </div>

          <span
            title={
              overlayReady
                ? '页面批注浮层已建立双向通信'
                : '等待页面加载批注浮层'
            }
            className="hidden lg:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-[#101010] border border-[#333333] text-[11px] text-[#888888] shrink-0"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                overlayReady ? 'bg-[#16884c]' : 'bg-[#777777]'
              }`}
            />
            <span>{overlayReady ? '浮层已同步' : '等待浮层'}</span>
          </span>
        </div>

        {/* Viewport Segmented Toggle */}
        <div className="ars-segmented shrink-0" role="group" aria-label="视口切换">
          {VIEWPORT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => setViewport(preset.id)}
              className={`ars-seg-btn ${viewport === preset.id ? 'active' : ''}`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Refresh & External Open Icon Buttons */}
        <div className="flex items-center gap-1.5 shrink-0">
          {iframeLoading && (
            <Loader2 className="w-3.5 h-3.5 text-[#888888] animate-spin mr-1" />
          )}
          <button
            type="button"
            onClick={onRefresh}
            title="刷新预览"
            aria-label="刷新预览"
            className="ars-icon-btn"
          >
            <RefreshCw className="w-[15px] h-[15px]" strokeWidth={1.75} />
          </button>
          <a
            href={proxyUrl}
            target="_blank"
            rel="noreferrer"
            title="在新窗口打开"
            aria-label="在新窗口打开"
            className="ars-icon-btn"
          >
            <ExternalLink className="w-[15px] h-[15px]" strokeWidth={1.75} />
          </a>
        </div>
      </div>

      {/* Offline / Proxy Error Banner */}
      {proxyReachable === 'offline' && (
        <div className="shrink-0 px-[18px] py-2 bg-[#111111] border-b border-[#b85c5c] flex items-center justify-between gap-3 text-[12px] text-[#f3b2b2]">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#f3b2b2] shrink-0" />
            <span className="truncate">
              代理无法连接到目标地址{' '}
              <code className="font-mono text-[#ffffff]">{targetUrl}</code>
              ，请确认本地开发服务器已启动。
            </span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="ars-action-link shrink-0"
          >
            重试
          </button>
        </div>
      )}

      {/* Drafting Sheet Canvas Stage + Browser Frame */}
      <div className="flex-1 min-h-0 ars-canvas-grid overflow-auto px-5 py-5 flex justify-center items-stretch">
        <div
          style={frameWidthStyle}
          className="w-full h-full min-h-[480px] flex flex-col bg-[#111111] border border-[#929292] rounded-[12px] overflow-hidden transition-[max-width] duration-200"
        >
          {/* 34px Monochrome Browser Chrome */}
          <div className="h-[34px] shrink-0 px-[14px] flex items-center justify-between bg-[#111111] border-b border-[#222222]">
            <div className="flex items-center gap-[7px]">
              <span className="w-[9px] h-[9px] rounded-full bg-[#444444]" />
              <span className="w-[9px] h-[9px] rounded-full bg-[#444444]" />
              <span className="w-[9px] h-[9px] rounded-full bg-[#444444]" />
            </div>
            <div
              title={browserUrlHint}
              className="ars-font-dot text-[11px] tracking-[0.5px] text-[#777777] truncate max-w-[70%]"
            >
              {browserUrlHint}
            </div>
            <div className="w-10" aria-hidden="true" />
          </div>

          {/* Live Proxied Iframe */}
          <div className="relative flex-1 min-h-0 bg-white">
            <iframe
              ref={iframeRef}
              key={`${proxyUrl}:${reloadKey}`}
              src={proxyUrl}
              title="ARS 网页代理预览"
              onLoad={() => {
                setIframeLoading(false);
                onIframeLoad();
              }}
              onError={() => {
                setIframeLoading(false);
                onIframeError();
              }}
              className="w-full h-full border-0 bg-white block"
            />
          </div>
        </div>
      </div>
    </main>
  );
}
