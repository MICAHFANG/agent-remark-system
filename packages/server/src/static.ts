import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Context } from 'hono';

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

function getServerPackageRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, '..');
}

export function getDefaultOverlayBundlePath(): string {
  return path.resolve(
    getServerPackageRoot(),
    '../overlay/dist/overlay.global.js',
  );
}

export function getDefaultWebDistDir(): string {
  return path.resolve(getServerPackageRoot(), '../web/dist');
}

function getMimeTypeForStaticFile(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

export function serveOverlayBundle(c: Context, overlayBundlePath: string): Response {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-cache',
  };

  if (!fs.existsSync(overlayBundlePath) || !fs.statSync(overlayBundlePath).isFile()) {
    return c.json(
      {
        error: {
          code: 'OVERLAY_NOT_BUILT',
          message:
            'ARS overlay bundle has not been built yet (expected packages/overlay/dist/overlay.global.js). Run `pnpm --filter @ars/overlay build`.',
        },
      },
      404,
      corsHeaders,
    );
  }

  const content = fs.readFileSync(overlayBundlePath);
  return new Response(new Uint8Array(content), {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/javascript; charset=utf-8',
      'Content-Length': String(content.byteLength),
    },
  });
}

function resolveContainedStaticFile(
  rootDir: string,
  reqPath: string,
): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(reqPath);
  } catch {
    return null;
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    return null;
  }

  const trimmed = decoded.replace(/^\/+/, '');
  if (trimmed.length === 0) {
    return null;
  }

  const resolvedRoot = path.resolve(rootDir);
  const candidate = path.resolve(resolvedRoot, trimmed);
  const prefix = resolvedRoot.endsWith(path.sep)
    ? resolvedRoot
    : `${resolvedRoot}${path.sep}`;

  if (candidate !== resolvedRoot && !candidate.startsWith(prefix)) {
    return null;
  }

  if (!fs.existsSync(candidate)) {
    return null;
  }

  const stat = fs.statSync(candidate);
  if (!stat.isFile()) {
    return null;
  }

  // Symlink escape guard
  const realRoot = fs.realpathSync(resolvedRoot);
  const realCandidate = fs.realpathSync(candidate);
  const realPrefix = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;
  if (!realCandidate.startsWith(realPrefix)) {
    return null;
  }

  return realCandidate;
}

const WORKBENCH_NOT_BUILT_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ARS Server Running</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: #0d0f12;
      color: #e6e8ec;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    main {
      max-width: 520px;
      background: #161a20;
      border: 1px solid #2a303b;
      border-radius: 12px;
      padding: 24px;
    }
    h1 { margin: 0 0 8px; font-size: 18px; }
    p { margin: 0 0 12px; font-size: 14px; line-height: 1.5; color: #a3adbc; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      background: #0d1015;
      padding: 2px 6px;
      border-radius: 4px;
      color: #e2e8f0;
    }
    a { color: #60a5fa; }
  </style>
</head>
<body>
  <main>
    <h1>ARS API Server Is Running</h1>
    <p>The Workbench frontend bundle (<code>packages/web/dist</code>) has not been built yet.</p>
    <p>Build it with <code>pnpm --filter @ars/web build</code>, or inspect the API directly at <a href="/api/health">/api/health</a>.</p>
  </main>
</body>
</html>`;

export function serveWebSpa(c: Context, webDistDir: string): Response {
  const reqPath = c.req.path;

  if (fs.existsSync(webDistDir) && fs.statSync(webDistDir).isDirectory()) {
    const matchedAsset = resolveContainedStaticFile(webDistDir, reqPath);
    if (matchedAsset) {
      const content = fs.readFileSync(matchedAsset);
      const isHashedAsset = reqPath.startsWith('/assets/');
      return new Response(new Uint8Array(content), {
        status: 200,
        headers: {
          'Content-Type': getMimeTypeForStaticFile(matchedAsset),
          'Content-Length': String(content.byteLength),
          'Cache-Control': isHashedAsset
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        },
      });
    }

    const indexPath = path.join(webDistDir, 'index.html');
    if (fs.existsSync(indexPath) && fs.statSync(indexPath).isFile()) {
      const html = fs.readFileSync(indexPath);
      return new Response(new Uint8Array(html), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': String(html.byteLength),
          'Cache-Control': 'no-cache',
        },
      });
    }
  }

  return new Response(WORKBENCH_NOT_BUILT_HTML, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
