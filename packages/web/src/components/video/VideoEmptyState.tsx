import { useState } from 'react';
import { Check, Copy, Film } from 'lucide-react';

export interface VideoEmptyStateProps {
  onNotify: (variant: 'info' | 'success' | 'error', message: string) => void;
}

const SINGLE_CMD = 'ars add-video <video.mp4> --subtitles <captions.srt>';
const MULTI_CMD = 'ars import-videos <manifest.json>';

export function VideoEmptyState({ onNotify }: VideoEmptyStateProps) {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const copyCliCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      onNotify('success', '已复制 CLI 导入指令');
      window.setTimeout(
        () => setCopiedCmd((prev) => (prev === cmd ? null : prev)),
        1800,
      );
    } catch {
      onNotify('error', '复制到剪贴板失败');
    }
  };

  return (
    <main className="flex flex-col min-w-0 min-h-0 bg-[#101010] border-r border-[#222222]">
      <div className="flex-1 ars-canvas-grid flex items-center justify-center p-6">
        <div className="max-w-[500px] w-full rounded-[10px] border border-dashed border-[#444444] bg-[#111111] p-7 space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[8px] bg-[#252525] border border-[#333333] flex items-center justify-center text-[#f5f5f5] shrink-0">
              <Film className="w-5 h-5" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-[14px] font-bold text-[#f5f5f5]">
                尚未导入待审阅视频
              </h2>
              <p className="text-[12px] text-[#888888] mt-0.5">
                在终端通过 CLI 注册本地成片（零拷贝）并附带帧同步字幕与 AI 高光图钉：
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {[
              {
                label: '导入单条视频（含可选 SRT/VTT/JSON 字幕）',
                cmd: SINGLE_CMD,
              },
              {
                label: '批量导入多条视频与 AI 高光图钉 Manifest',
                cmd: MULTI_CMD,
              },
            ].map((item) => (
              <div
                key={item.cmd}
                className="rounded-[6px] bg-[#090909] border border-[#2c2c2c] p-2.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#888888]">
                    {item.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyCliCommand(item.cmd)}
                    className="ars-action-link !text-[10px] !py-[2px] !px-2"
                  >
                    {copiedCmd === item.cmd ? (
                      <>
                        <Check className="w-3 h-3 text-[#6cc794]" />
                        <span className="text-[#6cc794]">已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>复制</span>
                      </>
                    )}
                  </button>
                </div>
                <pre className="font-mono text-[11px] text-[#f5f5f5] overflow-x-auto">
                  {item.cmd}
                </pre>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
