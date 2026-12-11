import {
  ALLOWED_IMAGE_MIME_TYPES,
  type AllowedImageMimeType,
} from '@ars/core/types';
import type { DraftImageAttachment } from '../types/workbench';

const ALLOWED_SET = new Set<string>(ALLOWED_IMAGE_MIME_TYPES);

export function isAllowedImageFile(file: File): boolean {
  if (ALLOWED_SET.has(file.type)) return true;
  // Fallback check by extension when clipboard/OS leaves file.type empty
  return /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name);
}

export function inferMimeType(file: File): AllowedImageMimeType {
  if (ALLOWED_SET.has(file.type)) {
    return file.type as AllowedImageMimeType;
  }
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('无法读取图片内容'));
      }
    };
    reader.onerror = () => reject(new Error('读取图片文件失败'));
    reader.readAsDataURL(file);
  });
}

export async function filesToDraftAttachments(
  files: File[],
  maxCount: number,
): Promise<{ accepted: DraftImageAttachment[]; rejected: string[] }> {
  const accepted: DraftImageAttachment[] = [];
  const rejected: string[] = [];

  for (const file of files) {
    if (accepted.length >= maxCount) {
      rejected.push(`${file.name || '图片'}（超过上限 ${maxCount} 张）`);
      continue;
    }
    if (!isAllowedImageFile(file)) {
      rejected.push(`${file.name || '文件'}（不支持的格式）`);
      continue;
    }
    const dataUrl = await readFileAsDataUrl(file);
    const mimeType = inferMimeType(file);
    const ext = mimeType.split('/')[1]?.replace('svg+xml', 'svg') ?? 'png';
    accepted.push({
      id: crypto.randomUUID(),
      dataUrl,
      filename: file.name || `paste-${Date.now()}.${ext}`,
      mimeType,
      kind: 'reference',
    });
  }

  return { accepted, rejected };
}

export function extractImageFilesFromClipboard(
  data: DataTransfer | null | undefined,
): File[] {
  if (!data) return [];
  const files: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  if (files.length === 0 && data.files?.length) {
    for (const file of Array.from(data.files)) {
      if (isAllowedImageFile(file)) files.push(file);
    }
  }
  return files;
}

export function extractImageFilesFromDataTransfer(
  data: DataTransfer | null | undefined,
): File[] {
  if (!data?.files?.length) return [];
  return Array.from(data.files).filter(isAllowedImageFile);
}
