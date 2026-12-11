import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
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
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="本地接入脚本"
      subtitle="在本地开发入口引入以下脚本，即可启用 DOM 节点精准定位与悬浮批注同步。"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="ars-btn-secondary"
          >
            关闭
          </button>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="ars-btn-primary"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#6cc794]" />
                <span>已复制脚本标签</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>复制脚本标签</span>
              </>
            )}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-[12px] text-[#888888]">
        <p className="leading-[1.55]">
          默认通过独立端口反向代理（网页预览）即可无侵入标注。仅在遇到特殊 HTTPS、登录态或跨域限制时，将下方脚本插入目标页面{' '}
          <code className="px-1.5 py-0.5 rounded-[3px] bg-[#252525] border border-[#333333] text-[#f5f5f5] font-mono text-[11px]">
            &lt;/body&gt;
          </code>{' '}
          前即可加载隔离浮层。
        </p>

        <div className="space-y-1.5">
          <div className="text-[11px] text-[#888888]">脚本标签</div>
          <pre className="ars-code-block whitespace-pre-wrap break-all select-all leading-relaxed">
            {scriptSnippet}
          </pre>
        </div>
      </div>
    </Modal>
  );
}
