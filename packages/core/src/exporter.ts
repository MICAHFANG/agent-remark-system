import type {
  Anchor,
  AnchorKind,
  ExportFormat,
  ExportPayload,
  MetaRecord,
  RemarkWithRelations,
  VideoTranscriptDiffItem,
} from './types.js';
import { formatTimeMs } from './video-subtitles.js';

function round2(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

const ANCHOR_FORMATTERS: {
  [K in AnchorKind]: (anchor: Extract<Anchor, { kind: K }>) => string[];
} = {
  'web-element': (a) => {
    const lines = [
      `- **Anchor Kind**: \`web-element\``,
      `- **CSS Selector**: \`${a.selector}\``,
    ];
    if (a.fallbackSelectors && a.fallbackSelectors.length > 0) {
      lines.push(
        `- **Fallback Selectors**: ${a.fallbackSelectors.map((s) => `\`${s}\``).join(', ')}`,
      );
    }
    if (a.tagName) lines.push(`- **Tag**: \`<${a.tagName}>\``);
    if (a.sectionTitle) lines.push(`- **Section**: ${a.sectionTitle}`);
    if (a.textExcerpt) lines.push(`- **Text Excerpt**: "${a.textExcerpt}"`);
    lines.push(
      `- **Rect**: x=${round2(a.rect.x)}, y=${round2(a.rect.y)}, w=${round2(a.rect.width)}, h=${round2(a.rect.height)}`,
    );
    lines.push(
      `- **Viewport / Scroll**: ${a.viewport.width}x${a.viewport.height} (scroll: ${round2(a.scroll.x)}, ${round2(a.scroll.y)})`,
    );
    return lines;
  },
  'web-region': (a) => {
    const lines = [
      `- **Anchor Kind**: \`web-region\``,
      `- **Rect**: x=${round2(a.rect.x)}, y=${round2(a.rect.y)}, w=${round2(a.rect.width)}, h=${round2(a.rect.height)}`,
    ];
    if (a.selector) lines.push(`- **Nearest Selector**: \`${a.selector}\``);
    if (a.sectionTitle) lines.push(`- **Section**: ${a.sectionTitle}`);
    if (a.textExcerpt) lines.push(`- **Text Excerpt**: "${a.textExcerpt}"`);
    lines.push(
      `- **Viewport / Scroll**: ${a.viewport.width}x${a.viewport.height} (scroll: ${round2(a.scroll.x)}, ${round2(a.scroll.y)})`,
    );
    return lines;
  },
  'web-page': (a) => {
    const lines = [`- **Anchor Kind**: \`web-page\``];
    if (a.title) lines.push(`- **Page Title**: ${a.title}`);
    if (a.viewport) {
      lines.push(`- **Viewport**: ${a.viewport.width}x${a.viewport.height}`);
    }
    if (a.scroll) {
      lines.push(`- **Scroll**: ${round2(a.scroll.x)}, ${round2(a.scroll.y)}`);
    }
    return lines;
  },
  'image-point': (a) => {
    const pxX = Math.round((a.xPct / 100) * a.naturalWidth);
    const pxY = Math.round((a.yPct / 100) * a.naturalHeight);
    return [
      `- **Anchor Kind**: \`image-point\``,
      `- **Point**: (${round2(a.xPct)}%, ${round2(a.yPct)}%) ≈ (${pxX}px, ${pxY}px)`,
      `- **Natural Size**: ${a.naturalWidth}x${a.naturalHeight}`,
    ];
  },
  'image-region': (a) => {
    const pxX = Math.round((a.xPct / 100) * a.naturalWidth);
    const pxY = Math.round((a.yPct / 100) * a.naturalHeight);
    const pxW = Math.round((a.wPct / 100) * a.naturalWidth);
    const pxH = Math.round((a.hPct / 100) * a.naturalHeight);
    return [
      `- **Anchor Kind**: \`image-region\``,
      `- **Region (%)**: x=${round2(a.xPct)}%, y=${round2(a.yPct)}%, w=${round2(a.wPct)}%, h=${round2(a.hPct)}%`,
      `- **Region (px)**: x=${pxX}, y=${pxY}, w=${pxW}, h=${pxH} (of ${a.naturalWidth}x${a.naturalHeight})`,
    ];
  },
  'image-page': (a) => [
    `- **Anchor Kind**: \`image-page\``,
    `- **Natural Size**: ${a.naturalWidth}x${a.naturalHeight}`,
  ],
  'video-point': (a) => {
    const pxX = Math.round((a.xPct / 100) * a.videoWidth);
    const pxY = Math.round((a.yPct / 100) * a.videoHeight);
    const framePart = a.frame !== undefined ? ` (frame #${a.frame})` : '';
    const lines = [
      `- **Anchor Kind**: \`video-point\``,
      `- **Timestamp**: \`${formatTimeMs(a.timeMs)}\`${framePart}`,
      `- **Point**: (${round2(a.xPct)}%, ${round2(a.yPct)}%) ≈ (${pxX}px, ${pxY}px)`,
      `- **Video Size**: ${a.videoWidth}x${a.videoHeight}`,
    ];
    if (a.segmentId) lines.push(`- **Segment ID**: \`${a.segmentId}\``);
    if (a.subtitleExcerpt) {
      lines.push(`- **Subtitle Excerpt**: "${a.subtitleExcerpt}"`);
    }
    return lines;
  },
  'video-region': (a) => {
    const pxX = Math.round((a.xPct / 100) * a.videoWidth);
    const pxY = Math.round((a.yPct / 100) * a.videoHeight);
    const pxW = Math.round((a.wPct / 100) * a.videoWidth);
    const pxH = Math.round((a.hPct / 100) * a.videoHeight);
    const framePart = a.frame !== undefined ? ` (frame #${a.frame})` : '';
    const lines = [
      `- **Anchor Kind**: \`video-region\``,
      `- **Timestamp**: \`${formatTimeMs(a.timeMs)}\`${framePart}`,
      `- **Region (%)**: x=${round2(a.xPct)}%, y=${round2(a.yPct)}%, w=${round2(a.wPct)}%, h=${round2(a.hPct)}%`,
      `- **Region (px)**: x=${pxX}, y=${pxY}, w=${pxW}, h=${pxH} (of ${a.videoWidth}x${a.videoHeight})`,
    ];
    if (a.segmentId) lines.push(`- **Segment ID**: \`${a.segmentId}\``);
    if (a.subtitleExcerpt) {
      lines.push(`- **Subtitle Excerpt**: "${a.subtitleExcerpt}"`);
    }
    return lines;
  },
  'video-transcript': (a) => {
    const lines = [
      `- **Anchor Kind**: \`video-transcript\``,
      `- **Segment ID**: \`${a.segmentId}\``,
      `- **Time Range**: \`${formatTimeMs(a.startMs)}\` – \`${formatTimeMs(a.endMs)}\``,
      `- **Original Subtitle**: "${a.originalText}"`,
    ];
    if (a.editedText !== undefined && a.editedText !== a.originalText) {
      lines.push(`- **Edited Subtitle**: "${a.editedText}"`);
    }
    if (a.selectedText) {
      lines.push(`- **Selected Text**: "${a.selectedText}"`);
    }
    return lines;
  },
  'audio-point': (a) => {
    const lines = [
      `- **Anchor Kind**: \`audio-point\``,
      `- **Timestamp**: \`${formatTimeMs(a.timeMs)}\``,
    ];
    if (a.segmentId) lines.push(`- **Segment ID**: \`${a.segmentId}\``);
    if (a.subtitleExcerpt) {
      lines.push(`- **Subtitle Excerpt**: "${a.subtitleExcerpt}"`);
    }
    return lines;
  },
  'audio-region': (a) => {
    const durationMs = Math.max(0, Math.round(a.endMs - a.startMs));
    const durationSec = round2(durationMs / 1000);
    const lines = [
      `- **Anchor Kind**: \`audio-region\``,
      `- **Time Range**: \`${formatTimeMs(a.startMs)}\` – \`${formatTimeMs(a.endMs)}\` (${durationSec}s)`,
    ];
    if (a.segmentId) lines.push(`- **Segment ID**: \`${a.segmentId}\``);
    if (a.subtitleExcerpt) {
      lines.push(`- **Subtitle Excerpt**: "${a.subtitleExcerpt}"`);
    }
    return lines;
  },
  'audio-transcript': (a) => {
    const lines = [
      `- **Anchor Kind**: \`audio-transcript\``,
      `- **Segment ID**: \`${a.segmentId}\``,
      `- **Time Range**: \`${formatTimeMs(a.startMs)}\` – \`${formatTimeMs(a.endMs)}\``,
      `- **Original Transcript**: "${a.originalText}"`,
    ];
    if (a.editedText !== undefined && a.editedText !== a.originalText) {
      lines.push(`- **Edited Transcript**: "${a.editedText}"`);
    }
    if (a.selectedText) {
      lines.push(`- **Selected Text**: "${a.selectedText}"`);
    }
    return lines;
  },
};

function formatAnchorLines(anchor: Anchor): string[] {
  switch (anchor.kind) {
    case 'web-element':
      return ANCHOR_FORMATTERS['web-element'](anchor);
    case 'web-region':
      return ANCHOR_FORMATTERS['web-region'](anchor);
    case 'web-page':
      return ANCHOR_FORMATTERS['web-page'](anchor);
    case 'image-point':
      return ANCHOR_FORMATTERS['image-point'](anchor);
    case 'image-region':
      return ANCHOR_FORMATTERS['image-region'](anchor);
    case 'image-page':
      return ANCHOR_FORMATTERS['image-page'](anchor);
    case 'video-point':
      return ANCHOR_FORMATTERS['video-point'](anchor);
    case 'video-region':
      return ANCHOR_FORMATTERS['video-region'](anchor);
    case 'video-transcript':
      return ANCHOR_FORMATTERS['video-transcript'](anchor);
    case 'audio-point':
      return ANCHOR_FORMATTERS['audio-point'](anchor);
    case 'audio-region':
      return ANCHOR_FORMATTERS['audio-region'](anchor);
    case 'audio-transcript':
      return ANCHOR_FORMATTERS['audio-transcript'](anchor);
  }
}

export function buildExportPayload(
  meta: MetaRecord,
  remarks: RemarkWithRelations[],
  exportedAt: string = new Date().toISOString(),
  transcriptDiffs?: VideoTranscriptDiffItem[],
): ExportPayload {
  return {
    workspacePath: meta.workspacePath,
    targetUrl: meta.targetUrl,
    exportedAt,
    count: remarks.length,
    remarks,
    ...(transcriptDiffs !== undefined ? { transcriptDiffs } : {}),
  };
}

export function formatRemarksJson(
  meta: MetaRecord,
  remarks: RemarkWithRelations[],
  exportedAt?: string,
  transcriptDiffs?: VideoTranscriptDiffItem[],
): string {
  return JSON.stringify(
    buildExportPayload(meta, remarks, exportedAt, transcriptDiffs),
    null,
    2,
  );
}

function formatTranscriptDiffsMarkdown(
  diffs: readonly VideoTranscriptDiffItem[],
): string[] {
  const lines: string[] = [`## Transcript Edits (${diffs.length})`, ''];

  for (const diff of diffs) {
    const startTs = formatTimeMs(diff.startMs);
    const endTs = formatTimeMs(diff.endMs);
    const framePart =
      diff.startFrame !== undefined &&
      diff.startFrame !== null &&
      diff.endFrame !== undefined &&
      diff.endFrame !== null
        ? ` | frames #${diff.startFrame}–#${diff.endFrame}`
        : diff.startFrame !== undefined && diff.startFrame !== null
          ? ` | frame #${diff.startFrame}`
          : '';
    const statusLabel = diff.approved ? 'approved' : 'unapproved';

    lines.push(
      `### ${diff.targetTitle} — Segment #${diff.seqNo} (\`${startTs}\` – \`${endTs}\`${framePart}) [${statusLabel}]`,
    );
    lines.push('');
    lines.push(`- **Target**: \`${diff.targetRef}\``);
    if (diff.audioAbsPath) {
      lines.push(`- **Audio File**: \`${diff.audioAbsPath}\``);
    } else if (diff.videoAbsPath) {
      lines.push(`- **Video File**: \`${diff.videoAbsPath}\``);
    }
    lines.push(`- **Segment ID**: \`${diff.segmentId}\``);
    if (diff.speaker) {
      lines.push(`- **Speaker**: ${diff.speaker}`);
    }
    lines.push('');
    lines.push('```diff');
    lines.push(`- Original: ${diff.originalText}`);
    lines.push(`+ Edited: ${diff.editedText}`);
    lines.push('```');
    lines.push('');
  }

  return lines;
}

export function formatRemarksMarkdown(
  meta: MetaRecord,
  remarks: RemarkWithRelations[],
  exportedAt: string = new Date().toISOString(),
  transcriptDiffs?: VideoTranscriptDiffItem[],
): string {
  const diffs = transcriptDiffs ?? [];
  const lines: string[] = [
    `# ARS Remarks Export (${remarks.length})`,
    '',
    `- **Workspace**: \`${meta.workspacePath}\``,
    ...(meta.targetUrl ? [`- **Target URL**: ${meta.targetUrl}`] : []),
    `- **Exported At**: ${exportedAt}`,
    '',
  ];

  if (remarks.length === 0 && diffs.length === 0) {
    lines.push('_No matching remarks found._');
    return lines.join('\n');
  }

  if (remarks.length === 0) {
    lines.push('_No matching remarks found._');
    lines.push('');
  }

  for (const remark of remarks) {
    lines.push(
      `## #${remark.seqNo} [${remark.severity}] (${remark.category}) — ${remark.status}`,
    );
    lines.push('');
    if (remark.target) {
      lines.push(
        `- **Target**: ${remark.target.title} (\`${remark.target.kind}\`: \`${remark.target.ref}\`)`,
      );
      if (
        remark.target.meta?.kind === 'image' &&
        remark.target.meta.absPath
      ) {
        lines.push(`- **Target Image File**: \`${remark.target.meta.absPath}\``);
      } else if (
        remark.target.meta?.kind === 'video' &&
        remark.target.meta.absPath
      ) {
        lines.push(`- **Target Video File**: \`${remark.target.meta.absPath}\``);
      } else if (
        remark.target.meta?.kind === 'audio' &&
        remark.target.meta.absPath
      ) {
        lines.push(`- **Target Audio File**: \`${remark.target.meta.absPath}\``);
      }
    }
    lines.push(`- **Route / Ref**: \`${remark.routeOrRef}\``);
    lines.push(...formatAnchorLines(remark.anchor));
    lines.push('');
    lines.push('### Feedback');
    lines.push('');
    lines.push(
      remark.content.trim().length > 0
        ? remark.content
        : '_(Image-only remark — inspect attached reference image(s) below.)_',
    );

    if (remark.agentReply) {
      lines.push('');
      lines.push('### Agent Reply');
      lines.push('');
      lines.push(remark.agentReply);
    }

    if (remark.attachments.length > 0) {
      lines.push('');
      lines.push('### Attachments (inspect via `read_file`)');
      lines.push('');
      for (const att of remark.attachments) {
        const dims =
          att.width && att.height ? `, ${att.width}x${att.height}` : '';
        lines.push(
          `- [${att.kind}] \`${att.filename}\` (${att.mimeType}${dims}): \`${att.absPath}\``,
        );
      }
    }

    lines.push('');
    lines.push('---');
    lines.push('');
  }

  if (diffs.length > 0) {
    lines.push(...formatTranscriptDiffsMarkdown(diffs));
  }

  if (remarks.length > 0) {
    const seqList = remarks.map((r) => r.seqNo).join(' ');
    lines.push(
      `> After fixing, run: \`ars resolve ${seqList} --note "<summary of changes and verification>"\``,
    );
  }

  return lines.join('\n');
}

const EXPORTERS: Record<
  ExportFormat,
  (
    meta: MetaRecord,
    remarks: RemarkWithRelations[],
    exportedAt?: string,
    transcriptDiffs?: VideoTranscriptDiffItem[],
  ) => string
> = {
  md: formatRemarksMarkdown,
  json: formatRemarksJson,
};

export function exportRemarks(
  meta: MetaRecord,
  remarks: RemarkWithRelations[],
  format: ExportFormat = 'md',
  exportedAt?: string,
  transcriptDiffs?: VideoTranscriptDiffItem[],
): string {
  return EXPORTERS[format](meta, remarks, exportedAt, transcriptDiffs);
}
