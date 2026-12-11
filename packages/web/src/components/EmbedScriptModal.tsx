import { useState } from 'react';
import { Check, Code2, Copy } from 'lucide-react';
import { Modal } from './ui/Modal';

export interface EmbedScriptModalProps {
  open: boolean;
  onClose: () => void;
  apiOrigin: string;
}

export function EmbedScriptModal({
  open,
  onClose,
  apiOrigin,
}: EmbedScriptModalProps) {
  const [copied, setCopied] = useState(false);

  const scriptSnippet = `<script src="${apiOrigin}/overlay.js" data-ars-api="${apiOrigin}" async></script>`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(scriptSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="1 行接入脚本（非代理模式兜底）"
      subtitle="当目标站点不方便走 ARS 本地反向代理时，可将下方脚本临时贴入页面 HTML 尾部。"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-zinc-200 transition-colors"
        >
          关闭
        </button>
      }
    >
      <div className="space-y-3 text-xs text-zinc-300">
        <p className="leading-relaxed text-zinc-400">
          使用独立端口反向代理（Web 预览 Tab）通常无需任何代码改动。仅在遇到特殊 HTTPS/登录态或跨域限制时，将此行脚本加入目标页面的{' '}
          <code className="px-1 py-0.5 rounded bg-white/10 text-zinc-200 font-mono">
            &lt;/body&gt;
          </code>{' '}
          前即可加载悬浮批注层（Shadow DOM 完全隔离样式）。
        </p>

        <div className="rounded-lg border border-white/10 bg-[#0B0D12] p-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 font-medium">
              <Code2 className="w-3.5 h-3.5 text-indigo-400" />
              <span>HTML Script Tag</span>
            </span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-500/30 transition-colors"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-400" />
                  <span>已复制</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" />
                  <span>复制脚本</span>
                </>
              )}
            </button>
          </div>
          <pre className="font-mono text-[11px] text-zinc-100 whitespace-pre-wrap break-all select-all leading-relaxed">
            {scriptSnippet}
          </pre>
        </div>
      </div>
    </Modal>
  );
}
