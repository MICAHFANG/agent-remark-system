import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ExportPayloadSchema,
  openArsWorkspace,
  saveAttachmentFile,
  type StartArsServerOptions,
} from '@ars/core';
import { runCli, type CliIO } from '../cli.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'ars-cli-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makePngBytes(width: number, height: number): Buffer {
  const buf = Buffer.alloc(24);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

async function execCli(
  argv: string[],
  options: Omit<CliIO, 'stdout' | 'stderr'> = {},
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  let stdout = '';
  let stderr = '';
  const exitCode = await runCli(argv, {
    ...options,
    stdout: (chunk) => {
      stdout += chunk;
    },
    stderr: (chunk) => {
      stderr += chunk;
    },
  });
  return { exitCode, stdout, stderr };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@ars/cli — Full Agent & Workspace Roundtrip', () => {
  it('returns clear error when run outside an initialized .ars workspace', async () => {
    const dir = makeTempDir();
    const res = await execCli(['list'], { cwd: dir });
    expect(res.exitCode).toBe(1);
    expect(res.stderr).toContain('WORKSPACE_NOT_FOUND');
    expect(res.stderr).toContain('ars init');
  });

  it('supports init, nested upward lookup, add-image, pull (md/json), status, and resolve roundtrip', async () => {
    const root = makeTempDir();
    fs.mkdirSync(path.join(root, '.git'));
    const nestedDir = path.join(root, 'src', 'pages');
    fs.mkdirSync(nestedDir, { recursive: true });

    // 1. ars init
    const initRes = await execCli(
      ['init', '--target', 'http://localhost:3333'],
      { cwd: root },
    );
    expect(initRes.exitCode).toBe(0);
    expect(initRes.stdout).toContain('Initialized ARS workspace');
    expect(initRes.stdout).toContain('added .ars/');

    // 2. ars add-image from nested directory
    const designPath = path.join(root, 'designs', 'hero.png');
    fs.mkdirSync(path.dirname(designPath), { recursive: true });
    fs.writeFileSync(designPath, makePngBytes(1440, 900));

    const addImgRes = await execCli(
      ['add-image', '../../designs/hero.png', '--title', 'Hero Design'],
      { cwd: nestedDir },
    );
    expect(addImgRes.exitCode).toBe(0);
    expect(addImgRes.stdout).toContain('Registered image target');
    expect(addImgRes.stdout).toContain('designs/hero.png');
    expect(addImgRes.stdout).toContain('1440x900');

    // Re-adding the same image updates rather than duplicates
    const addImgAgain = await execCli(['add-image', 'designs/hero.png'], {
      cwd: root,
    });
    expect(addImgAgain.exitCode).toBe(0);
    expect(addImgAgain.stdout).toContain('Updated image target');

    // Seed two remarks (1 web + 1 image) with an attachment
    const ws = openArsWorkspace(root);
    let attAbsPath = '';
    try {
      const targets = ws.repo.listTargets();
      const webTarget = targets.find((t) => t.kind === 'web')!;
      const imgTarget = targets.find((t) => t.kind === 'image')!;
      expect(targets).toHaveLength(2);

      const r1 = ws.repo.createRemark({
        targetId: webTarget.id,
        category: 'layout',
        severity: 'blocker',
        routeOrRef: '/customers',
        anchor: {
          kind: 'web-element',
          selector: '.customer-grid > .card:nth-child(2)',
          sectionTitle: 'Customer Stories',
          textExcerpt: 'Acme Corp',
          rect: { x: 40, y: 300, width: 320, height: 220 },
          viewport: { width: 1440, height: 900 },
          scroll: { x: 0, y: 180 },
        },
        content: 'Logo overlaps subtitle on 1440px viewport',
      });

      const saved = saveAttachmentFile(ws.paths.attachmentsDir, {
        data: makePngBytes(400, 300),
        mimeType: 'image/png',
        prefix: 'ref',
      });
      attAbsPath = saved.absPath;
      ws.repo.addAttachment({
        remarkId: r1.id,
        kind: 'reference',
        filename: saved.filename,
        mimeType: saved.mimeType,
        width: saved.width,
        height: saved.height,
      });

      ws.repo.createRemark({
        targetId: imgTarget.id,
        category: 'visual',
        severity: 'normal',
        routeOrRef: 'designs/hero.png',
        anchor: {
          kind: 'image-point',
          xPct: 50,
          yPct: 25,
          naturalWidth: 1440,
          naturalHeight: 900,
        },
        content: 'Increase headline contrast',
      });
    } finally {
      ws.close();
    }

    // 3. ars list from nested directory
    const listRes = await execCli(['list'], { cwd: nestedDir });
    expect(listRes.exitCode).toBe(0);
    expect(listRes.stdout).toContain('#1');
    expect(listRes.stdout).toContain('#2');
    expect(listRes.stdout).toContain('/customers');

    // 4. ars pull --format md & --format json + --ids
    const pullMd = await execCli(['pull', '--format', 'md'], { cwd: nestedDir });
    expect(pullMd.exitCode).toBe(0);
    expect(pullMd.stdout).toContain('.customer-grid > .card:nth-child(2)');
    expect(pullMd.stdout).toContain(attAbsPath);
    expect(pullMd.stdout).toContain('(50%, 25%) ≈ (720px, 225px)');

    const pullJson = await execCli(['pull', '--format', 'json', '--ids', '2'], {
      cwd: nestedDir,
    });
    expect(pullJson.exitCode).toBe(0);
    const payload = ExportPayloadSchema.parse(JSON.parse(pullJson.stdout));
    expect(payload.count).toBe(1);
    expect(payload.remarks[0]!.seqNo).toBe(2);

    // 5. ars status & ars resolve roundtrip
    const statusRes = await execCli(['status', '#1', 'in_progress'], {
      cwd: nestedDir,
    });
    expect(statusRes.exitCode).toBe(0);
    expect(statusRes.stdout).toContain('Updated #1 -> in_progress');

    const resolveRes = await execCli(
      ['resolve', '1', '#2', '--note', 'Fixed grid overlap and boosted contrast'],
      { cwd: nestedDir },
    );
    expect(resolveRes.exitCode).toBe(0);
    expect(resolveRes.stdout).toContain('Resolved #1, #2');

    // Verify open list is now empty and resolved list shows both with agentReply
    const openAfter = await execCli(['list', '--status', 'open'], { cwd: root });
    expect(openAfter.exitCode).toBe(0);
    expect(openAfter.stdout).toContain('No remarks matching status="open"');

    const resolvedPull = await execCli(
      ['pull', '--status', 'resolved', '--format', 'json'],
      { cwd: root },
    );
    const resolvedPayload = ExportPayloadSchema.parse(
      JSON.parse(resolvedPull.stdout),
    );
    expect(resolvedPayload.count).toBe(2);
    expect(resolvedPayload.remarks[0]!.agentReply).toBe(
      'Fixed grid overlap and boosted contrast',
    );
    expect(resolvedPayload.remarks[0]!.resolvedAt).not.toBeNull();
  });

  it('handles ars serve gracefully when @ars/server is absent and delegates when present', async () => {
    const root = makeTempDir();
    await execCli(['init', '--target', 'http://localhost:3333'], { cwd: root });

    // Missing @ars/server case
    const missingRes = await execCli(['serve'], {
      cwd: root,
      loadServerModule: async () => {
        const err = new Error(
          "Cannot find package '@ars/server'",
        ) as NodeJS.ErrnoException;
        err.code = 'ERR_MODULE_NOT_FOUND';
        throw err;
      },
    });
    expect(missingRes.exitCode).toBe(1);
    expect(missingRes.stderr).toContain('SERVER_NOT_INSTALLED');
    expect(missingRes.stderr).toContain('@ars/server');

    // Present @ars/server case + SIGINT/SIGTERM graceful shutdown
    let receivedOpts: StartArsServerOptions | null = null;
    let closeCalls = 0;
    const signals = new EventEmitter();
    const exitPromise = new Promise<number>((resolve) => {
      void execCli(
        [
          'serve',
          '--target',
          'http://localhost:4000',
          '--port',
          '4401',
          '--proxy-port',
          '4402',
        ],
        {
          cwd: root,
          signalTarget: signals,
          exit: (code) => resolve(code),
          loadServerModule: async () => ({
            async startArsServer(opts) {
              receivedOpts = opts;
              return {
                serverPort: opts.port ?? 4321,
                proxyPort: opts.proxyPort ?? 4322,
                serverUrl: `http://localhost:${opts.port ?? 4321}`,
                proxyUrl: `http://localhost:${opts.proxyPort ?? 4322}`,
                async close() {
                  closeCalls += 1;
                },
              };
            },
          }),
        },
      ).then((okRes) => {
        expect(okRes.exitCode).toBe(0);
        expect(receivedOpts).toEqual({
          workspaceRoot: path.resolve(root),
          targetUrl: 'http://localhost:4000',
          port: 4401,
          proxyPort: 4402,
        });
        expect(okRes.stdout).toContain('http://localhost:4401');
        expect(okRes.stdout).toContain('http://localhost:4402');
        signals.emit('SIGINT');
      });
    });

    expect(await exitPromise).toBe(0);
    expect(closeCalls).toBe(1);
    expect(signals.listenerCount('SIGINT')).toBe(0);
    expect(signals.listenerCount('SIGTERM')).toBe(0);

    // EADDRINUSE case prints clear --port / --proxy-port hint
    const portBusyRes = await execCli(
      ['serve', '--port', '4321', '--proxy-port', '4322'],
      {
        cwd: root,
        signalTarget: null,
        loadServerModule: async () => ({
          async startArsServer() {
            const err = new Error(
              'listen EADDRINUSE: address already in use 127.0.0.1:4321',
            ) as NodeJS.ErrnoException;
            err.code = 'EADDRINUSE';
            throw err;
          },
        }),
      },
    );
    expect(portBusyRes.exitCode).toBe(1);
    expect(portBusyRes.stderr).toContain('PORT_IN_USE');
    expect(portBusyRes.stderr).toContain('--port');
    expect(portBusyRes.stderr).toContain('--proxy-port');
  });

  it('outputs ars guide and installs SKILL.md via ars skill install', async () => {
    const tmpSkillsRoot = makeTempDir('ars-skill-dest-');

    const guideRes = await execCli(['guide']);
    expect(guideRes.exitCode).toBe(0);
    expect(guideRes.stdout).toContain('ars pull --status open --format md');
    expect(guideRes.stdout).toContain('ars resolve');

    const installRes = await execCli([
      'skill',
      'install',
      '--dir',
      tmpSkillsRoot,
    ]);
    expect(installRes.exitCode).toBe(0);
    const installedPath = path.join(tmpSkillsRoot, 'ars', 'SKILL.md');
    expect(fs.existsSync(installedPath)).toBe(true);
    const installedContent = fs.readFileSync(installedPath, 'utf8');
    expect(installedContent).toContain('name: ars');
    expect(installedContent).toContain('ars resolve');
  });
});
