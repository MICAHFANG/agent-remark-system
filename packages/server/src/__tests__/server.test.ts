import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ExportPayloadSchema,
  HealthResponseSchema,
  RemarkListResponseSchema,
  RemarkResponseSchema,
  ResolveRemarksResponseSchema,
  TargetListResponseSchema,
  TargetResponseSchema,
  initArsWorkspace,
  type RunningArsServer,
} from '@ars/core';
import {
  injectOverlayScript,
  startArsServer,
  stripFrameAncestorsFromCsp,
} from '../index.js';

function createFakePngBuffer(width: number, height: number): Buffer {
  // Valid PNG signature + IHDR chunk with exact big-endian width & height
  const buf = Buffer.alloc(33);
  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR chunk length = 13
  buf.writeUInt32BE(13, 8);
  // Chunk type = 'IHDR'
  buf.write('IHDR', 12, 'ascii');
  // Width & Height
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  // Bit depth=8, color type=2, compression=0, filter=0, interlace=0
  buf.set([8, 2, 0, 0, 0], 24);
  // Placeholder CRC
  buf.writeUInt32BE(0, 29);
  return buf;
}

function toPngDataUrl(width: number, height: number): string {
  return `data:image/png;base64,${createFakePngBuffer(width, height).toString('base64')}`;
}

interface UpstreamFixture {
  server: http.Server;
  url: string;
  lastHeaders: http.IncomingHttpHeaders | null;
  close(): Promise<void>;
}

async function startMockUpstream(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  onUpgrade?: (
    req: http.IncomingMessage,
    socket: net.Socket,
    head: Buffer,
  ) => void,
): Promise<UpstreamFixture> {
  const openSockets = new Set<net.Socket>();
  const fixture: UpstreamFixture = {
    server: http.createServer((req, res) => {
      fixture.lastHeaders = req.headers;
      handler(req, res);
    }),
    url: '',
    lastHeaders: null,
    close: () =>
      new Promise((resolve) => {
        for (const s of openSockets) {
          s.destroy();
        }
        openSockets.clear();
        fixture.server.close(() => resolve());
        fixture.server.closeAllConnections();
      }),
  };

  fixture.server.on('connection', (sock) => {
    openSockets.add(sock);
    sock.once('close', () => openSockets.delete(sock));
  });

  if (onUpgrade) {
    fixture.server.on('upgrade', (req, socket, head) => {
      const netSock = socket as net.Socket;
      openSockets.add(netSock);
      netSock.once('close', () => openSockets.delete(netSock));
      onUpgrade(req, netSock, head);
    });
  }

  await new Promise<void>((resolve) => {
    fixture.server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = fixture.server.address() as net.AddressInfo;
  fixture.url = `http://127.0.0.1:${addr.port}`;
  return fixture;
}

async function getUnusedPort(): Promise<number> {
  const srv = net.createServer();
  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const port = (srv.address() as net.AddressInfo).port;
  await new Promise<void>((resolve) => srv.close(() => resolve()));
  return port;
}

const cleanupTasks: Array<() => Promise<void> | void> = [];

function createTempWorkspace(targetUrl?: string | null): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ars-server-test-'));
  initArsWorkspace({
    workspaceRoot: dir,
    targetUrl: targetUrl ?? undefined,
    keepTracked: true,
  });
  cleanupTasks.push(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

async function bootServer(
  workspaceRoot: string,
  extra: {
    targetUrl?: string | null;
    overlayBundlePath?: string;
    webDistDir?: string;
  } = {},
): Promise<RunningArsServer> {
  const running = await startArsServer({
    workspaceRoot,
    port: 0,
    proxyPort: 0,
    ...extra,
  });
  cleanupTasks.push(() => running.close());
  return running;
}

afterEach(async () => {
  while (cleanupTasks.length > 0) {
    const task = cleanupTasks.pop();
    if (task) {
      await task();
    }
  }
});

describe('pure proxy helpers', () => {
  it('injects overlay script before </body> or </html> without duplicating', () => {
    const html = '<!doctype html><html><body><h1>Hi</h1></body></html>';
    const injected = injectOverlayScript(html, 4321);
    expect(injected).toBe(
      '<!doctype html><html><body><h1>Hi</h1><script src="http://localhost:4321/overlay.js" data-ars-api="http://localhost:4321" data-ars-embed="1" async></script></body></html>',
    );
    // Idempotent if already present
    expect(injectOverlayScript(injected, 4321)).toBe(injected);

    const noBody = '<html><div>Minimal</div></html>';
    expect(injectOverlayScript(noBody, 4321)).toContain(
      '<script src="http://localhost:4321/overlay.js" data-ars-api="http://localhost:4321" data-ars-embed="1" async></script></html>',
    );
  });

  it('strips frame-ancestors from CSP while preserving other directives and permitting ARS origin', () => {
    expect(
      stripFrameAncestorsFromCsp(
        "default-src 'self'; frame-ancestors 'none'; img-src * data:",
      ),
    ).toBe("default-src 'self'; img-src * data:");
    expect(stripFrameAncestorsFromCsp("FRAME-ANCESTORS 'self'")).toBeNull();
    expect(
      stripFrameAncestorsFromCsp(
        "script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
        'http://localhost:4321',
      ),
    ).toBe(
      "script-src 'self' http://localhost:4321; connect-src 'self' http://localhost:4321",
    );
  });
});

describe('@ars/server REST API, uploads, security & static hosting', () => {
  it('serves strict /api/health, enforces localhost CORS, and handles CRUD + resolve + export', async () => {
    const root = createTempWorkspace('http://127.0.0.1:3333');
    const server = await bootServer(root);

    // Health check & CORS
    const healthRes = await fetch(`${server.serverUrl}/api/health`, {
      headers: { Origin: 'http://localhost:3333' },
    });
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('access-control-allow-origin')).toBe(
      'http://localhost:3333',
    );
    const health = HealthResponseSchema.strict().parse(await healthRes.json());
    expect(health.ok).toBe(true);
    expect(health.serverPort).toBe(server.serverPort);
    expect(health.proxyPort).toBe(server.proxyPort);
    expect(health.targetUrl).toBe('http://127.0.0.1:3333');

    // Disallowed foreign origin receives no CORS header
    const evilCorsRes = await fetch(`${server.serverUrl}/api/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(evilCorsRes.headers.get('access-control-allow-origin')).toBeNull();

    // Targets CRUD
    const createTargetRes = await fetch(`${server.serverUrl}/api/targets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'web',
        title: 'Marketing Site',
        ref: 'http://localhost:3000',
        meta: { kind: 'web', baseUrl: 'http://localhost:3000' },
      }),
    });
    expect(createTargetRes.status).toBe(201);
    const createdTarget = TargetResponseSchema.parse(
      await createTargetRes.json(),
    ).target;

    const patchTargetRes = await fetch(
      `${server.serverUrl}/api/targets/${createdTarget.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Updated Marketing Site' }),
      },
    );
    expect(patchTargetRes.status).toBe(200);
    expect(
      TargetResponseSchema.parse(await patchTargetRes.json()).target.title,
    ).toBe('Updated Marketing Site');

    const listTargetsRes = await fetch(`${server.serverUrl}/api/targets`);
    const listedTargets = TargetListResponseSchema.parse(
      await listTargetsRes.json(),
    ).targets;
    expect(listedTargets.some((t) => t.id === createdTarget.id)).toBe(true);

    // Remarks CRUD with inline attachment
    const createRemarkRes = await fetch(`${server.serverUrl}/api/remarks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetId: createdTarget.id,
        category: 'layout',
        severity: 'blocker',
        routeOrRef: '/pricing',
        anchor: {
          kind: 'web-element',
          selector: 'section.pricing > h2',
          textExcerpt: 'Pricing Plans',
          rect: { x: 100, y: 200, width: 320, height: 44 },
          viewport: { width: 1440, height: 900 },
          scroll: { x: 0, y: 120 },
        },
        content: 'Increase heading spacing on desktop.',
        attachments: [
          {
            dataUrl: toPngDataUrl(64, 32),
            filename: 'ref.png',
            kind: 'reference',
          },
        ],
      }),
    });
    expect(createRemarkRes.status).toBe(201);
    const createdRemark = RemarkResponseSchema.parse(
      await createRemarkRes.json(),
    ).remark;
    expect(createdRemark.seqNo).toBe(1);
    expect(createdRemark.attachments).toHaveLength(1);
    expect(createdRemark.attachments[0]?.width).toBe(64);
    expect(createdRemark.attachments[0]?.height).toBe(32);

    // Serve uploaded attachment binary
    const attFilename = createdRemark.attachments[0]!.filename;
    const attFileRes = await fetch(
      `${server.serverUrl}/api/attachments/file/${attFilename}`,
    );
    expect(attFileRes.status).toBe(200);
    expect(attFileRes.headers.get('content-type')).toBe('image/png');
    const attBytes = Buffer.from(await attFileRes.arrayBuffer());
    expect(attBytes.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    // Upload a second attachment via multipart/form-data
    const mpForm = new FormData();
    mpForm.append(
      'file',
      new File([new Uint8Array(createFakePngBuffer(120, 80))], 'shot.png', {
        type: 'image/png',
      }),
    );
    mpForm.append('kind', 'snapshot');
    const mpAttRes = await fetch(
      `${server.serverUrl}/api/remarks/${createdRemark.id}/attachments`,
      { method: 'POST', body: mpForm },
    );
    expect(mpAttRes.status).toBe(201);
    const mpAttJson = (await mpAttRes.json()) as {
      attachment: { id: string; width: number; height: number; kind: string };
    };
    expect(mpAttJson.attachment.width).toBe(120);
    expect(mpAttJson.attachment.height).toBe(80);
    expect(mpAttJson.attachment.kind).toBe('snapshot');

    // Delete second attachment
    const delAttRes = await fetch(
      `${server.serverUrl}/api/attachments/${mpAttJson.attachment.id}`,
      { method: 'DELETE' },
    );
    expect(delAttRes.status).toBe(200);

    // List remarks filtered by status & ids
    const listRes = await fetch(
      `${server.serverUrl}/api/remarks?status=open&ids=1`,
    );
    expect(listRes.status).toBe(200);
    const listed = RemarkListResponseSchema.parse(await listRes.json());
    expect(listed.remarks).toHaveLength(1);
    expect(listed.counts.open).toBe(1);

    // Export JSON (ExportPayloadSchema) + raw JSON + Markdown
    const exportJsonRes = await fetch(
      `${server.serverUrl}/api/export?format=json&status=open`,
    );
    expect(exportJsonRes.status).toBe(200);
    const exportPayload = ExportPayloadSchema.parse(await exportJsonRes.json());
    expect(exportPayload.count).toBe(1);

    const exportRawJsonRes = await fetch(
      `${server.serverUrl}/api/export?format=json&raw=1`,
    );
    expect(exportRawJsonRes.status).toBe(200);
    expect(exportRawJsonRes.headers.get('content-type')).toContain('text/plain');
    expect(JSON.parse(await exportRawJsonRes.text()).count).toBe(1);

    const exportMdRes = await fetch(
      `${server.serverUrl}/api/export?format=md&status=open&ids=1`,
    );
    expect(exportMdRes.status).toBe(200);
    expect(exportMdRes.headers.get('content-type')).toContain('text/markdown');
    const mdText = await exportMdRes.text();
    expect(mdText).toContain('# ARS Remarks Export (1)');
    expect(mdText).toContain('## #1 [blocker] (layout)');

    // Update remark
    const patchRemarkRes = await fetch(
      `${server.serverUrl}/api/remarks/${createdRemark.id}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'in_progress' }),
      },
    );
    expect(patchRemarkRes.status).toBe(200);
    expect(
      RemarkResponseSchema.parse(await patchRemarkRes.json()).remark.status,
    ).toBe('in_progress');

    // Batch resolve
    const resolveRes = await fetch(`${server.serverUrl}/api/remarks/resolve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seqNos: [1],
        note: 'Added mt-8 to pricing section heading.',
      }),
    });
    expect(resolveRes.status).toBe(200);
    const resolved = ResolveRemarksResponseSchema.parse(
      await resolveRes.json(),
    ).remarks;
    expect(resolved[0]?.status).toBe('resolved');
    expect(resolved[0]?.agentReply).toBe(
      'Added mt-8 to pricing section heading.',
    );

    // Delete remark & target
    const delRemarkRes = await fetch(
      `${server.serverUrl}/api/remarks/${createdRemark.id}`,
      { method: 'DELETE' },
    );
    expect(delRemarkRes.status).toBe(200);

    const delTargetRes = await fetch(
      `${server.serverUrl}/api/targets/${createdTarget.id}`,
      { method: 'DELETE' },
    );
    expect(delTargetRes.status).toBe(200);
  });

  it('supports image target uploads via both JSON dataUrl and multipart/form-data, and blocks non-image file reads', async () => {
    const root = createTempWorkspace();
    const server = await bootServer(root);

    // 1. JSON dataUrl upload
    const jsonUploadRes = await fetch(
      `${server.serverUrl}/api/targets/upload-image`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl: toPngDataUrl(800, 600),
          filename: 'hero-design.png',
          title: 'Hero Design Mockup',
        }),
      },
    );
    expect(jsonUploadRes.status).toBe(201);
    const jsonTarget = TargetResponseSchema.parse(
      await jsonUploadRes.json(),
    ).target;
    expect(jsonTarget.kind).toBe('image');
    expect(jsonTarget.title).toBe('Hero Design Mockup');
    expect(jsonTarget.meta?.kind).toBe('image');
    if (jsonTarget.meta?.kind === 'image') {
      expect(jsonTarget.meta.width).toBe(800);
      expect(jsonTarget.meta.height).toBe(600);
      expect(jsonTarget.meta.mimeType).toBe('image/png');
    }

    // Stream uploaded image target
    const targetFileRes = await fetch(
      `${server.serverUrl}/api/targets/${jsonTarget.id}/file`,
    );
    expect(targetFileRes.status).toBe(200);
    expect(targetFileRes.headers.get('content-type')).toBe('image/png');
    expect((await targetFileRes.arrayBuffer()).byteLength).toBe(33);

    // 2. multipart/form-data upload
    const form = new FormData();
    form.append(
      'file',
      new File([new Uint8Array(createFakePngBuffer(1280, 720))], 'banner.png', {
        type: 'image/png',
      }),
    );
    form.append('title', 'Banner Design');

    const mpUploadRes = await fetch(
      `${server.serverUrl}/api/targets/upload-image`,
      {
        method: 'POST',
        body: form,
      },
    );
    expect(mpUploadRes.status).toBe(201);
    const mpTarget = TargetResponseSchema.parse(
      await mpUploadRes.json(),
    ).target;
    expect(mpTarget.title).toBe('Banner Design');
    if (mpTarget.meta?.kind === 'image') {
      expect(mpTarget.meta.width).toBe(1280);
      expect(mpTarget.meta.height).toBe(720);
    }

    const mpFileRes = await fetch(
      `${server.serverUrl}/api/targets/${mpTarget.id}/file`,
    );
    expect(mpFileRes.status).toBe(200);
    expect(mpFileRes.headers.get('content-type')).toBe('image/png');

    // 3. Security guard: target pointing to a non-image file must be rejected
    const secretTxt = path.join(root, 'secret.txt');
    fs.writeFileSync(secretTxt, 'TOP SECRET DATA', 'utf8');

    const sneakyTargetRes = await fetch(`${server.serverUrl}/api/targets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'image',
        title: 'Sneaky',
        ref: 'secret.txt',
        meta: { kind: 'image', absPath: secretTxt, mimeType: 'image/png' },
      }),
    });
    expect(sneakyTargetRes.status).toBe(201);
    const sneakyTarget = TargetResponseSchema.parse(
      await sneakyTargetRes.json(),
    ).target;

    const sneakyReadRes = await fetch(
      `${server.serverUrl}/api/targets/${sneakyTarget.id}/file`,
    );
    expect(sneakyReadRes.status).toBe(403);
  });

  it('rejects evil Origin, evil Host (DNS rebinding), and non-JSON/multipart Content-Type on API writes', async () => {
    const root = createTempWorkspace('http://127.0.0.1:3333');
    const server = await bootServer(root);

    // 1. Cross-origin mutating request with evil Origin -> 403
    const evilOriginPost = await fetch(`${server.serverUrl}/api/remarks`, {
      method: 'POST',
      headers: {
        Origin: 'http://evil.example',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        routeOrRef: '/',
        anchor: { kind: 'web-page' },
        content: 'forged',
      }),
    });
    expect(evilOriginPost.status).toBe(403);
    expect(
      ((await evilOriginPost.json()) as { error: { code: string } }).error.code,
    ).toBe('SECURITY_ERROR');

    // 2. Simple-request CSRF attempt with Content-Type: text/plain -> 415
    const textPlainPost = await fetch(`${server.serverUrl}/api/remarks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
      },
      body: JSON.stringify({
        routeOrRef: '/',
        anchor: { kind: 'web-page' },
        content: 'forged via text/plain',
      }),
    });
    expect(textPlainPost.status).toBe(415);
    expect(
      ((await textPlainPost.json()) as { error: { code: string } }).error.code,
    ).toBe('UNSUPPORTED_MEDIA_TYPE');

    // 3. DNS rebinding attempt with non-local Host header -> 403
    const rebindRes = await new Promise<{ status: number; body: string }>(
      (resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: server.serverPort,
            path: '/api/config',
            method: 'PATCH',
            headers: {
              Host: 'evil.com',
              'Content-Type': 'application/json',
            },
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () =>
              resolve({
                status: res.statusCode ?? 0,
                body: Buffer.concat(chunks).toString('utf8'),
              }),
            );
          },
        );
        req.on('error', reject);
        req.write(JSON.stringify({ targetUrl: 'http://169.254.169.254' }));
        req.end();
      },
    );
    expect(rebindRes.status).toBe(403);
    expect(JSON.parse(rebindRes.body).error.code).toBe('SECURITY_ERROR');

    // Verify targetUrl was NOT modified by any rejected request
    const health = HealthResponseSchema.parse(
      await (await fetch(`${server.serverUrl}/api/health`)).json(),
    );
    expect(health.targetUrl).toBe('http://127.0.0.1:3333');
  });

  it('rejects path traversal on /api/attachments/file/:filename', async () => {
    const root = createTempWorkspace();
    const server = await bootServer(root);

    const traversalAttempts = [
      '/api/attachments/file/..%2F..%2Fetc%2Fpasswd',
      '/api/attachments/file/..%5Csecret.png',
      '/api/attachments/file/.hidden.png',
      '/api/attachments/file/nested/file.png',
    ];

    for (const urlPath of traversalAttempts) {
      const res = await fetch(`${server.serverUrl}${urlPath}`);
      expect(res.status).toBe(403);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe('SECURITY_ERROR');
    }
  });

  it('serves /overlay.js with wildcard CORS and SPA static fallback gracefully', async () => {
    const root = createTempWorkspace();
    const tmpAssets = fs.mkdtempSync(path.join(os.tmpdir(), 'ars-static-test-'));
    cleanupTasks.push(() =>
      fs.rmSync(tmpAssets, { recursive: true, force: true }),
    );

    const missingOverlay = path.join(tmpAssets, 'missing-overlay.js');
    const missingWebDist = path.join(tmpAssets, 'missing-web');

    // Missing build artifacts return graceful responses
    const serverMissing = await bootServer(root, {
      overlayBundlePath: missingOverlay,
      webDistDir: missingWebDist,
    });

    const missingOverlayRes = await fetch(`${serverMissing.serverUrl}/overlay.js`);
    expect(missingOverlayRes.status).toBe(404);
    expect(missingOverlayRes.headers.get('access-control-allow-origin')).toBe('*');

    const missingSpaRes = await fetch(`${serverMissing.serverUrl}/targets/abc`);
    expect(missingSpaRes.status).toBe(200);
    expect(await missingSpaRes.text()).toContain('ARS API Server Is Running');

    // Unmatched API route still returns 404 JSON
    const missingApiRes = await fetch(`${serverMissing.serverUrl}/api/nope`);
    expect(missingApiRes.status).toBe(404);

    // Built artifacts serve JS & SPA index.html fallback
    const overlayPath = path.join(tmpAssets, 'overlay.global.js');
    fs.writeFileSync(overlayPath, 'window.__ARS_OVERLAY_LOADED__ = true;', 'utf8');

    const webDir = path.join(tmpAssets, 'web-dist');
    fs.mkdirSync(path.join(webDir, 'assets'), { recursive: true });
    fs.writeFileSync(
      path.join(webDir, 'index.html'),
      '<!doctype html><html><body><div id="root">Workbench</div></body></html>',
      'utf8',
    );
    fs.writeFileSync(
      path.join(webDir, 'assets', 'main.js'),
      'console.log("workbench");',
      'utf8',
    );

    const serverBuilt = await bootServer(root, {
      overlayBundlePath: overlayPath,
      webDistDir: webDir,
    });

    const overlayRes = await fetch(`${serverBuilt.serverUrl}/overlay.js`);
    expect(overlayRes.status).toBe(200);
    expect(overlayRes.headers.get('access-control-allow-origin')).toBe('*');
    expect(overlayRes.headers.get('content-type')).toContain('application/javascript');
    expect(await overlayRes.text()).toContain('__ARS_OVERLAY_LOADED__');

    const assetRes = await fetch(`${serverBuilt.serverUrl}/assets/main.js`);
    expect(assetRes.status).toBe(200);
    expect(await assetRes.text()).toContain('workbench');

    const spaRouteRes = await fetch(`${serverBuilt.serverUrl}/review/target-1`);
    expect(spaRouteRes.status).toBe(200);
    expect(await spaRouteRes.text()).toContain('<div id="root">Workbench</div>');
  });
});

describe('@ars/server reverse proxy', () => {
  it('injects overlay script into HTML, requests identity encoding, strips X-Frame-Options & CSP frame-ancestors, and preserves non-HTML routes', async () => {
    const upstream = await startMockUpstream((req, res) => {
      if (req.url === '/gzip-html') {
        // Simulate a misbehaving upstream that still gzips HTML
        const body = zlib.gzipSync(
          Buffer.from('<html><body><p>Compressed</p></body></html>'),
        );
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Encoding': 'gzip',
          'X-Frame-Options': 'SAMEORIGIN',
        });
        res.end(body);
        return;
      }

      if (req.url === '/_next/static/app.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end('console.log("next chunk");');
        return;
      }

      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy':
          "default-src 'self'; frame-ancestors 'none'; img-src *",
      });
      res.end('<!doctype html><html><body><h1>Hello ARS</h1></body></html>');
    });
    cleanupTasks.push(() => upstream.close());

    const root = createTempWorkspace(upstream.url);
    const server = await bootServer(root);

    // 1. HTML response gets overlay injected and framing headers stripped
    const htmlRes = await fetch(`${server.proxyUrl}/`, {
      headers: { 'Accept-Encoding': 'gzip, deflate, br' },
    });
    expect(htmlRes.status).toBe(200);
    expect(upstream.lastHeaders?.['accept-encoding']).toBe('identity');
    expect(htmlRes.headers.get('x-frame-options')).toBeNull();
    expect(htmlRes.headers.get('content-security-policy')).toBe(
      "default-src 'self'; img-src *",
    );

    const html = await htmlRes.text();
    const expectedScript = `<script src="http://localhost:${server.serverPort}/overlay.js" data-ars-api="http://localhost:${server.serverPort}" data-ars-embed="1" async></script>`;
    expect(html).toContain(`${expectedScript}</body>`);

    // 2. Even gzipped upstream HTML is safely decompressed before injection
    const gzipRes = await fetch(`${server.proxyUrl}/gzip-html`);
    expect(gzipRes.status).toBe(200);
    expect(gzipRes.headers.get('content-encoding')).toBeNull();
    expect(gzipRes.headers.get('x-frame-options')).toBeNull();
    const gzipHtml = await gzipRes.text();
    expect(gzipHtml).toContain('<p>Compressed</p>');
    expect(gzipHtml).toContain(expectedScript);

    // 3. Root-relative non-HTML assets pass through unmodified
    const jsRes = await fetch(`${server.proxyUrl}/_next/static/app.js`);
    expect(jsRes.status).toBe(200);
    expect(await jsRes.text()).toBe('console.log("next chunk");');
  });

  it('tunnels WebSocket / HMR upgrade connections to active upstream', async () => {
    const upstream = await startMockUpstream(
      (_req, res) => {
        res.writeHead(200);
        res.end('ok');
      },
      (_req, socket, head) => {
        socket.write(
          'HTTP/1.1 101 Switching Protocols\r\n' +
            'Upgrade: websocket\r\n' +
            'Connection: Upgrade\r\n\r\n',
        );
        if (head.length > 0) {
          socket.write(head);
        }
        socket.on('data', (chunk) => {
          socket.write(Buffer.concat([Buffer.from('echo:'), chunk]));
        });
      },
    );
    cleanupTasks.push(() => upstream.close());

    const root = createTempWorkspace(upstream.url);
    const server = await bootServer(root);

    const echoed = await new Promise<string>((resolve, reject) => {
      const sock = net.connect(server.proxyPort!, '127.0.0.1');
      let buf = '';
      let upgraded = false;

      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error('WebSocket upgrade tunnel timed out'));
      }, 5000);

      sock.on('connect', () => {
        sock.write(
          'GET /_next/webpack-hmr HTTP/1.1\r\n' +
            `Host: localhost:${server.proxyPort}\r\n` +
            'Upgrade: websocket\r\n' +
            'Connection: Upgrade\r\n' +
            'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n' +
            'Sec-WebSocket-Version: 13\r\n\r\n',
        );
      });

      sock.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        if (!upgraded && buf.includes('\r\n\r\n')) {
          upgraded = true;
          expect(buf).toContain('101 Switching Protocols');
          buf = '';
          sock.write('ping-hmr');
          return;
        }
        if (upgraded && buf.includes('echo:ping-hmr')) {
          clearTimeout(timer);
          sock.end();
          resolve(buf);
        }
      });

      sock.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });

    expect(echoed).toContain('echo:ping-hmr');
  });

  it('returns friendly 502 HTML when unconfigured or offline, and dynamically retargets via PATCH /api/config', async () => {
    const upstreamA = await startMockUpstream((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><div>Site A</div></body></html>');
    });
    const upstreamB = await startMockUpstream((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html><body><div>Site B</div></body></html>');
    });
    cleanupTasks.push(() => upstreamA.close());
    cleanupTasks.push(() => upstreamB.close());

    // 1. Start without targetUrl -> 502 friendly HTML
    const root = createTempWorkspace(null);
    const server = await bootServer(root);

    const unsetRes = await fetch(`${server.proxyUrl}/`);
    expect(unsetRes.status).toBe(502);
    expect(unsetRes.headers.get('content-type')).toContain('text/html');
    expect(await unsetRes.text()).toContain('Target URL Not Configured');

    // 2. Point to offline closed port -> 502 friendly HTML (ECONNREFUSED)
    const closedPort = await getUnusedPort();
    const offlineConfigRes = await fetch(`${server.serverUrl}/api/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUrl: `http://127.0.0.1:${closedPort}` }),
    });
    expect(offlineConfigRes.status).toBe(200);

    const offlineRes = await fetch(`${server.proxyUrl}/`);
    expect(offlineRes.status).toBe(502);
    expect(offlineRes.headers.get('content-type')).toContain('text/html');
    expect(await offlineRes.text()).toContain('Target Server Unreachable');

    // 3. Dynamically retarget live proxy to Upstream A
    const retargetARes = await fetch(`${server.serverUrl}/api/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUrl: upstreamA.url }),
    });
    expect(retargetARes.status).toBe(200);

    const bodyA = await (await fetch(`${server.proxyUrl}/`)).text();
    expect(bodyA).toContain('<div>Site A</div>');
    expect(bodyA).toContain('/overlay.js');

    // 4. Dynamically retarget live proxy to Upstream B without restarting
    const retargetBRes = await fetch(`${server.serverUrl}/api/config`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUrl: upstreamB.url }),
    });
    expect(retargetBRes.status).toBe(200);

    const bodyB = await (await fetch(`${server.proxyUrl}/`)).text();
    expect(bodyB).toContain('<div>Site B</div>');
    expect(bodyB).toContain('/overlay.js');

    // Health reflects updated targetUrl
    const healthAfter = HealthResponseSchema.parse(
      await (await fetch(`${server.serverUrl}/api/health`)).json(),
    );
    expect(healthAfter.targetUrl).toBe(upstreamB.url);
  });
});
