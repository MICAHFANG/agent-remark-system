import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AnchorSchema,
  ArsLimitExceededError,
  ArsSecurityError,
  ArsValidationError,
  ArsWorkspaceNotFoundError,
  ExportPayloadSchema,
  MAX_ATTACHMENTS_PER_REMARK,
  SCHEMA_VERSION,
  createArsRepository,
  deriveAnchorType,
  exportRemarks,
  findArsRoot,
  initArsWorkspace,
  openArsDb,
  openArsWorkspace,
  readImageDimensions,
  requireArsRoot,
  resolveSafeAttachmentPath,
  saveAttachmentFile,
} from '../index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'ars-core-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** Minimal valid PNG header (320x180) sufficient for header dimension parsing. */
function makePngBytes(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  // PNG signature
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length (13) + "IHDR"
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@ars/core — SQLite DB, PRAGMAs, Indexes & Workspace', () => {
  it('initializes SQLite with WAL mode, foreign_keys=ON, busy_timeout=5000, and required indexes idempotently', () => {
    const root = makeTempDir();
    const dbPath = path.join(root, '.ars', 'ars.db');

    const db1 = openArsDb(dbPath, {
      workspacePath: root,
      targetUrl: 'http://localhost:3333',
    });
    try {
      const journalMode = db1.sqlite.pragma('journal_mode', { simple: true });
      const foreignKeys = db1.sqlite.pragma('foreign_keys', { simple: true });
      const busyTimeout = db1.sqlite.pragma('busy_timeout', { simple: true });

      expect(String(journalMode).toLowerCase()).toBe('wal');
      expect(foreignKeys).toBe(1);
      expect(busyTimeout).toBe(5000);

      const remarkIndexes = db1.sqlite
        .prepare(`PRAGMA index_list('remarks')`)
        .all() as Array<{ name: string; unique: number }>;
      const remarkIndexMap = new Map(
        remarkIndexes.map((idx) => [idx.name, idx.unique]),
      );

      expect(remarkIndexMap.get('uidx_remarks_seq_no')).toBe(1);
      expect(remarkIndexMap.has('idx_remarks_target_id')).toBe(true);
      expect(remarkIndexMap.has('idx_remarks_status')).toBe(true);

      const attachmentIndexes = db1.sqlite
        .prepare(`PRAGMA index_list('attachments')`)
        .all() as Array<{ name: string }>;
      expect(
        attachmentIndexes.some((i) => i.name === 'idx_attachments_remark_id'),
      ).toBe(true);
    } finally {
      db1.close();
    }

    // Re-opening the same DB must be completely idempotent
    const db2 = openArsDb(dbPath);
    try {
      const repo = createArsRepository(db2, path.join(root, '.ars', 'attachments'));
      const meta = repo.getMeta();
      expect(meta.workspacePath).toBe(path.resolve(root));
      expect(meta.targetUrl).toBe('http://localhost:3333');
      expect(meta.schemaVersion).toBe(SCHEMA_VERSION);
    } finally {
      db2.close();
    }
  });

  it('walks up directories to find .ars/ars.db and manages .gitignore in git repos', () => {
    const root = makeTempDir();
    fs.mkdirSync(path.join(root, '.git'));
    const nested = path.join(root, 'apps', 'web', 'src', 'components');
    fs.mkdirSync(nested, { recursive: true });

    expect(findArsRoot(nested)).toBeNull();
    expect(() => requireArsRoot(nested)).toThrow(ArsWorkspaceNotFoundError);

    const first = initArsWorkspace({
      workspaceRoot: root,
      targetUrl: 'http://localhost:3000',
    });
    expect(first.alreadyInitialized).toBe(false);
    expect(first.gitignoreUpdated).toBe(true);
    expect(fs.existsSync(first.paths.dbPath)).toBe(true);
    expect(fs.existsSync(first.paths.attachmentsDir)).toBe(true);
    expect(
      fs.readFileSync(path.join(root, '.gitignore'), 'utf8'),
    ).toContain('.ars/\n');

    // Second init is idempotent and does not duplicate .gitignore entry
    const second = initArsWorkspace({ workspaceRoot: root });
    expect(second.alreadyInitialized).toBe(true);
    expect(second.gitignoreUpdated).toBe(false);
    const gitignoreLines = fs
      .readFileSync(path.join(root, '.gitignore'), 'utf8')
      .split('\n')
      .filter((l) => l.trim() === '.ars/');
    expect(gitignoreLines).toHaveLength(1);

    // Upward discovery from deeply nested directory
    expect(findArsRoot(nested)).toBe(path.resolve(root));
    expect(requireArsRoot(nested)).toBe(path.resolve(root));

    // keepTracked skips .gitignore modification
    const trackedRoot = makeTempDir();
    fs.mkdirSync(path.join(trackedRoot, '.git'));
    const trackedInit = initArsWorkspace({
      workspaceRoot: trackedRoot,
      keepTracked: true,
    });
    expect(trackedInit.gitignoreUpdated).toBe(false);
    expect(fs.existsSync(path.join(trackedRoot, '.gitignore'))).toBe(false);
  });
});

describe('@ars/core — Discriminated Union Anchors', () => {
  it('validates all 6 anchor variants and rejects loose/invalid shapes', () => {
    const validAnchors = [
      {
        kind: 'web-element' as const,
        selector: '#hero-cta',
        fallbackSelectors: ['button.primary'],
        sectionTitle: 'Hero',
        textExcerpt: 'Get Started',
        rect: { x: 10, y: 20, width: 120, height: 44 },
        viewport: { width: 1440, height: 900 },
        scroll: { x: 0, y: 0 },
      },
      {
        kind: 'web-region' as const,
        rect: { x: 100, y: 200, width: 400, height: 300 },
        viewport: { width: 1440, height: 900 },
        scroll: { x: 0, y: 120 },
      },
      {
        kind: 'web-page' as const,
        title: 'Customers',
      },
      {
        kind: 'image-point' as const,
        xPct: 42.5,
        yPct: 18.25,
        naturalWidth: 1920,
        naturalHeight: 1080,
      },
      {
        kind: 'image-region' as const,
        xPct: 10,
        yPct: 20,
        wPct: 30,
        hPct: 25,
        naturalWidth: 1200,
        naturalHeight: 800,
      },
      {
        kind: 'image-page' as const,
        naturalWidth: 800,
        naturalHeight: 600,
      },
    ];

    const expectedTypes = ['element', 'region', 'page', 'point', 'region', 'page'];
    validAnchors.forEach((a, idx) => {
      const parsed = AnchorSchema.parse(a);
      expect(deriveAnchorType(parsed)).toBe(expectedTypes[idx]);
    });

    // Reject missing kind / loose bag
    expect(AnchorSchema.safeParse({ selector: '.btn' }).success).toBe(false);
    // Reject web-element missing selector
    expect(
      AnchorSchema.safeParse({
        kind: 'web-element',
        rect: { x: 0, y: 0, width: 10, height: 10 },
        viewport: { width: 100, height: 100 },
        scroll: { x: 0, y: 0 },
      }).success,
    ).toBe(false);
    // Reject image-point out-of-range percentage
    expect(
      AnchorSchema.safeParse({
        kind: 'image-point',
        xPct: 150,
        yPct: 10,
        naturalWidth: 100,
        naturalHeight: 100,
      }).success,
    ).toBe(false);
  });
});

describe('@ars/core — Atomic seq_no, Zero-N+1 Batch Pull & Exporter', () => {
  it('allocates atomic monotonic seq_no values without reusing deleted numbers', () => {
    const root = makeTempDir();
    initArsWorkspace({ workspaceRoot: root, targetUrl: 'http://localhost:3333' });
    const ws = openArsWorkspace(root);
    try {
      const webTarget = ws.repo.ensureWebTarget('http://localhost:3333');
      const r1 = ws.repo.createRemark({
        targetId: webTarget.id,
        category: 'layout',
        severity: 'blocker',
        routeOrRef: '/pricing',
        anchor: { kind: 'web-page', title: 'Pricing' },
        content: 'Fix card alignment',
      });
      const r2 = ws.repo.createRemark({
        targetId: webTarget.id,
        category: 'copy',
        severity: 'nit',
        routeOrRef: '/pricing',
        anchor: { kind: 'web-page', title: 'Pricing' },
        content: 'Typo in heading',
      });

      expect(r1.seqNo).toBe(1);
      expect(r2.seqNo).toBe(2);

      // Delete #2 and ensure next created remark gets #3 (never reuses #2)
      expect(ws.repo.deleteRemark(2)).toBe(true);
      const r3 = ws.repo.createRemark({
        targetId: webTarget.id,
        category: 'bug',
        severity: 'normal',
        routeOrRef: '/pricing',
        anchor: { kind: 'web-page', title: 'Pricing' },
        content: 'Button click unresponsive',
      });
      expect(r3.seqNo).toBe(3);

      // Creating remark with invalid anchor throws ArsValidationError
      expect(() =>
        ws.repo.createRemark({
          targetId: webTarget.id,
          category: 'other',
          severity: 'normal',
          routeOrRef: '/',
          anchor: { kind: 'invalid' } as never,
          content: 'bad',
        }),
      ).toThrow(ArsValidationError);
    } finally {
      ws.close();
    }
  });

  it('batch-loads remarks, targets, and attachments with zero N+1 queries', () => {
    const root = makeTempDir();
    initArsWorkspace({ workspaceRoot: root, targetUrl: 'http://localhost:3333' });
    const ws = openArsWorkspace(root);
    try {
      const webTarget = ws.repo.ensureWebTarget('http://localhost:3333');
      const imgTarget = ws.repo.createTarget({
        kind: 'image',
        title: 'Landing Mockup',
        ref: 'designs/landing.png',
        meta: {
          kind: 'image',
          absPath: path.join(root, 'designs/landing.png'),
          mimeType: 'image/png',
          width: 1440,
          height: 900,
        },
      });

      const png = makePngBytes(640, 360);
      for (let i = 0; i < 10; i++) {
        const isImg = i % 2 === 1;
        const remark = ws.repo.createRemark({
          targetId: isImg ? imgTarget.id : webTarget.id,
          category: isImg ? 'visual' : 'layout',
          severity: i === 0 ? 'blocker' : 'normal',
          routeOrRef: isImg ? 'designs/landing.png' : `/page-${i}`,
          anchor: isImg
            ? {
                kind: 'image-region',
                xPct: 10,
                yPct: 20,
                wPct: 25,
                hPct: 15,
                naturalWidth: 1440,
                naturalHeight: 900,
              }
            : {
                kind: 'web-element',
                selector: `#card-${i}`,
                textExcerpt: `Card ${i}`,
                rect: { x: 10, y: 20, width: 200, height: 100 },
                viewport: { width: 1440, height: 900 },
                scroll: { x: 0, y: 0 },
              },
          content: `Remark #${i + 1}`,
        });

        // Attach 2 files to every remark (20 attachments total)
        for (let a = 0; a < 2; a++) {
          const saved = saveAttachmentFile(ws.paths.attachmentsDir, {
            data: png,
            mimeType: 'image/png',
            prefix: `r${i}`,
          });
          ws.repo.addAttachment({
            remarkId: remark.id,
            kind: a === 0 ? 'reference' : 'snapshot',
            filename: saved.filename,
            mimeType: saved.mimeType,
            width: saved.width,
            height: saved.height,
          });
        }
      }

      // Count SQL statements prepared during listRemarks() — must be constant O(1) = 3 SELECTs!
      const executedSql: string[] = [];
      const originalPrepare = ws.db.sqlite.prepare.bind(ws.db.sqlite);
      ws.db.sqlite.prepare = ((source: string) => {
        executedSql.push(source);
        return originalPrepare(source);
      }) as typeof ws.db.sqlite.prepare;

      const pulled = ws.repo.listRemarks({ status: 'open' });
      ws.db.sqlite.prepare = originalPrepare;

      expect(pulled).toHaveLength(10);
      expect(pulled.every((r) => r.attachments.length === 2)).toBe(true);
      expect(pulled.every((r) => r.target !== null)).toBe(true);
      // 1 SELECT remarks + 1 SELECT targets WHERE id IN (...) + 1 SELECT attachments WHERE remark_id IN (...)
      expect(executedSql).toHaveLength(3);

      // Verify Markdown & JSON export contents
      const meta = ws.repo.getMeta();
      const md = exportRemarks(meta, pulled, 'md');
      expect(md).toContain('## #1 [blocker] (layout) — open');
      expect(md).toContain('`#card-0`');
      expect(md).toContain('x=10%, y=20%, w=25%, h=15%');
      expect(md).toContain(pulled[0]!.attachments[0]!.absPath);
      expect(md).toContain('640x360');

      const jsonStr = exportRemarks(meta, pulled, 'json');
      const parsedPayload = ExportPayloadSchema.parse(JSON.parse(jsonStr));
      expect(parsedPayload.count).toBe(10);
      expect(parsedPayload.remarks[0]!.attachments[0]!.absPath).toBe(
        pulled[0]!.attachments[0]!.absPath,
      );
    } finally {
      ws.close();
    }
  });
});

describe('@ars/core — Attachment Security & Path Traversal Guard', () => {
  it('blocks every path traversal vector and enforces per-remark attachment limit', () => {
    const root = makeTempDir();
    initArsWorkspace({ workspaceRoot: root });
    const ws = openArsWorkspace(root);
    try {
      const badNames = [
        '../secret.png',
        '../../etc/passwd',
        'sub/file.png',
        'sub\\file.png',
        'foo..bar.png',
        '.hidden.png',
        'null\0byte.png',
        '',
        'space name.png',
      ];
      for (const bad of badNames) {
        expect(() =>
          resolveSafeAttachmentPath(ws.paths.attachmentsDir, bad),
        ).toThrow(ArsSecurityError);
      }

      const validPath = resolveSafeAttachmentPath(
        ws.paths.attachmentsDir,
        'ref-123_abc.png',
      );
      expect(validPath).toBe(
        path.join(ws.paths.attachmentsDir, 'ref-123_abc.png'),
      );

      // PNG dimension parsing
      const png = makePngBytes(1280, 720);
      expect(readImageDimensions(png)).toEqual({ width: 1280, height: 720 });

      // Enforce MAX_ATTACHMENTS_PER_REMARK (6)
      const target = ws.repo.ensureWebTarget('http://localhost:3333');
      const remark = ws.repo.createRemark({
        targetId: target.id,
        routeOrRef: '/',
        anchor: { kind: 'web-page' },
        content: '',
        category: 'visual',
        severity: 'normal',
      });

      const savedFiles: string[] = [];
      for (let i = 0; i < MAX_ATTACHMENTS_PER_REMARK; i++) {
        const saved = saveAttachmentFile(ws.paths.attachmentsDir, {
          data: png,
          mimeType: 'image/png',
        });
        savedFiles.push(saved.absPath);
        ws.repo.addAttachment({
          remarkId: remark.id,
          filename: saved.filename,
          mimeType: saved.mimeType,
          width: saved.width,
          height: saved.height,
        });
      }

      const extra = saveAttachmentFile(ws.paths.attachmentsDir, {
        data: png,
        mimeType: 'image/png',
      });
      expect(() =>
        ws.repo.addAttachment({
          remarkId: remark.id,
          filename: extra.filename,
          mimeType: extra.mimeType,
        }),
      ).toThrow(ArsLimitExceededError);

      // Deleting remark removes its attachment files on disk after tx commit
      expect(ws.repo.deleteRemark(remark.id)).toBe(true);
      for (const f of savedFiles) {
        expect(fs.existsSync(f)).toBe(false);
      }
    } finally {
      ws.close();
    }
  });
});
