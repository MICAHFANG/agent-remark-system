import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import zlib from 'node:zlib';

export interface ProxyController {
  getTargetUrl(): string | null;
  setTargetUrl(url: string | null): void;
}

export interface CreateProxyServerOptions {
  initialTargetUrl: string | null;
  getServerPort: () => number;
  getProxyPort: () => number;
  upstreamTimeoutMs?: number;
}

export interface ArsProxyServer {
  server: http.Server;
  controller: ProxyController;
  destroyActiveSockets(): void;
}

const DEFAULT_UPSTREAM_TIMEOUT_MS = 30_000;

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'trailers',
  'transfer-encoding',
  'upgrade',
]);

export function buildOverlayScriptTag(serverPort: number): string {
  const apiBase = `http://localhost:${serverPort}`;
  return `<script src="${apiBase}/overlay.js" data-ars-api="${apiBase}" data-ars-embed="1" async></script>`;
}

export function injectOverlayScript(html: string, serverPort: number): string {
  // Avoid double injection if host page already embedded the overlay script manually
  if (html.includes('data-ars-api=') && html.includes('/overlay.js')) {
    return html;
  }

  const tag = buildOverlayScriptTag(serverPort);
  const lower = html.toLowerCase();

  const bodyCloseIdx = lower.lastIndexOf('</body>');
  if (bodyCloseIdx !== -1) {
    return `${html.slice(0, bodyCloseIdx)}${tag}${html.slice(bodyCloseIdx)}`;
  }

  const htmlCloseIdx = lower.lastIndexOf('</html>');
  if (htmlCloseIdx !== -1) {
    return `${html.slice(0, htmlCloseIdx)}${tag}${html.slice(htmlCloseIdx)}`;
  }

  return `${html}${tag}`;
}

function isLocalDevHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.localhost')
  );
}

export function stripFrameAncestorsFromCsp(
  value: string,
  allowedArsOrigin?: string,
): string | null {
  const directives = value
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^frame-ancestors(?:\s|$)/i.test(part))
    .map((directive) => {
      if (!allowedArsOrigin) return directive;
      // Allow injected overlay.js and ARS API calls when target sets restrictive script-src / connect-src
      if (
        /^(?:script-src|script-src-elem|connect-src)(?:\s|$)/i.test(directive) &&
        !directive.includes(allowedArsOrigin)
      ) {
        return `${directive} ${allowedArsOrigin}`;
      }
      return directive;
    });

  return directives.length > 0 ? directives.join('; ') : null;
}

function sanitizeCspHeader(
  raw: string | string[] | undefined,
  allowedArsOrigin?: string,
): string | string[] | undefined {
  if (raw === undefined) return undefined;
  if (Array.isArray(raw)) {
    const cleaned = raw
      .map((item) => stripFrameAncestorsFromCsp(item, allowedArsOrigin))
      .filter((item): item is string => item !== null);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  const cleaned = stripFrameAncestorsFromCsp(raw, allowedArsOrigin);
  return cleaned ?? undefined;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderProxyErrorPage(params: {
  title: string;
  message: string;
  targetUrl: string | null;
  detail?: string;
}): string {
  const targetBlock = params.targetUrl
    ? `<p class="target">目标地址：<code>${escapeHtml(params.targetUrl)}</code></p>`
    : `<p class="target">当前尚未配置目标开发服务器地址。</p>`;

  const detailBlock = params.detail
    ? `<pre class="detail">${escapeHtml(params.detail)}</pre>`
    : '';

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(params.title)} — ARS 本地代理</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      padding: 24px;
      background-color: #101010;
      background-image: radial-gradient(#222222 1px, transparent 1px);
      background-size: 20px 20px;
      color: #f5f5f5;
      font-family: 'Inter', 'Noto Sans SC', -apple-system, BlinkMacSystemFont, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .card {
      width: 100%;
      max-width: 500px;
      background: #111111;
      border: 1px solid #555555;
      border-radius: 10px;
      padding: 22px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.55);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 600;
      color: #f3b2b2;
      background: #252525;
      border: 1px solid #b85c5c;
      border-radius: 3px;
      padding: 2px 8px;
      margin-bottom: 12px;
    }
    h1 {
      margin: 0 0 8px;
      font-size: 16px;
      font-weight: 700;
      color: #f5f5f5;
    }
    p {
      margin: 0 0 12px;
      font-size: 13px;
      line-height: 1.55;
      color: #888888;
    }
    .target code {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      color: #f5f5f5;
      background: #050505;
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid #333333;
    }
    .detail {
      margin: 0 0 16px;
      padding: 10px 12px;
      border-radius: 4px;
      background: #050505;
      border: 1px solid #333333;
      color: #888888;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding-top: 4px;
    }
    button {
      appearance: none;
      border: 1px solid #f5f5f5;
      background: #050505;
      color: #f5f5f5;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      padding: 7px 14px;
      border-radius: 3px;
      cursor: pointer;
      transition: background 140ms ease;
    }
    button:hover { background: #252525; }
  </style>
</head>
<body>
  <main class="card">
    <span class="badge">502 代理异常</span>
    <h1>${escapeHtml(params.title)}</h1>
    <p>${escapeHtml(params.message)}</p>
    ${targetBlock}
    ${detailBlock}
    <div class="actions">
      <button type="button" onclick="window.location.reload()">重试连接</button>
    </div>
  </main>
</body>
</html>`;
}

function sendProxyErrorHtml(
  res: http.ServerResponse,
  params: {
    title: string;
    message: string;
    targetUrl: string | null;
    detail?: string;
  },
): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  const html = renderProxyErrorPage(params);
  const body = Buffer.from(html, 'utf8');
  res.writeHead(502, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': String(body.byteLength),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function decompressBodyIfNeeded(
  buffer: Buffer,
  contentEncoding: string | undefined,
): Buffer {
  if (!contentEncoding) return buffer;
  const enc = contentEncoding.toLowerCase().trim();
  try {
    if (enc === 'gzip' || enc === 'x-gzip') {
      return zlib.gunzipSync(buffer);
    }
    if (enc === 'br') {
      return zlib.brotliDecompressSync(buffer);
    }
    if (enc === 'deflate') {
      return zlib.inflateSync(buffer);
    }
  } catch {
    // Fall back to raw buffer if upstream mislabeled content-encoding
  }
  return buffer;
}

function rewriteOriginHeader(
  headerValue: string,
  proxyOrigins: readonly string[],
  targetOrigin: string,
): string {
  for (const proxyOrigin of proxyOrigins) {
    if (headerValue === proxyOrigin) {
      return targetOrigin;
    }
    if (headerValue.startsWith(`${proxyOrigin}/`)) {
      return `${targetOrigin}${headerValue.slice(proxyOrigin.length)}`;
    }
  }
  return headerValue;
}

function sanitizeResponseHeaders(
  upstreamHeaders: http.IncomingHttpHeaders,
  targetOrigin: string,
  proxyOrigin: string,
  allowedArsOrigin?: string,
): Record<string, http.OutgoingHttpHeader> {
  const out: Record<string, http.OutgoingHttpHeader> = {};

  for (const [rawKey, rawValue] of Object.entries(upstreamHeaders)) {
    if (rawValue === undefined) continue;
    const key = rawKey.toLowerCase();

    // Always strip X-Frame-Options so Workbench iframe can embed the page
    if (key === 'x-frame-options') {
      continue;
    }

    // Strip frame-ancestors and permit local ARS overlay origin in CSP headers
    if (
      key === 'content-security-policy' ||
      key === 'content-security-policy-report-only'
    ) {
      const cleaned = sanitizeCspHeader(rawValue, allowedArsOrigin);
      if (cleaned !== undefined) {
        out[key] = cleaned;
      }
      continue;
    }

    // Keep same-origin redirects inside the reverse proxy
    if (key === 'location' && typeof rawValue === 'string') {
      if (rawValue === targetOrigin || rawValue.startsWith(`${targetOrigin}/`)) {
        out[key] = `${proxyOrigin}${rawValue.slice(targetOrigin.length)}`;
        continue;
      }
    }

    // Ensure cookies set by an HTTPS upstream still work over local HTTP proxy
    if (key === 'set-cookie' && Array.isArray(rawValue)) {
      out[key] = rawValue.map((cookie) => cookie.replace(/;\s*Secure\b/gi, ''));
      continue;
    }

    out[key] = rawValue;
  }

  return out;
}

export function createProxyServer(
  options: CreateProxyServerOptions,
): ArsProxyServer {
  let activeTargetUrl: string | null = options.initialTargetUrl;
  const timeoutMs = options.upstreamTimeoutMs ?? DEFAULT_UPSTREAM_TIMEOUT_MS;
  const activeSockets = new Set<net.Socket>();

  const trackSocket = (socket: net.Socket) => {
    activeSockets.add(socket);
    socket.once('close', () => {
      activeSockets.delete(socket);
    });
  };

  const destroyActiveSockets = () => {
    for (const sock of activeSockets) {
      if (!sock.destroyed) {
        sock.destroy();
      }
    }
    activeSockets.clear();
  };

  const controller: ProxyController = {
    getTargetUrl() {
      return activeTargetUrl;
    },
    setTargetUrl(url: string | null) {
      activeTargetUrl = url;
    },
  };

  const server = http.createServer((req, res) => {
    if (!activeTargetUrl) {
      sendProxyErrorHtml(res, {
        title: '未配置目标站点地址',
        message:
          '请在 ARS 批注工作台顶部地址栏配置目标开发服务器地址，或使用 `ars serve --target http://localhost:3000` 启动服务。',
        targetUrl: null,
      });
      return;
    }

    let target: URL;
    try {
      target = new URL(activeTargetUrl);
    } catch {
      sendProxyErrorHtml(res, {
        title: '目标站点地址格式无效',
        message: '当前配置的目标 URL 格式不正确，请检查协议与端口后重试。',
        targetUrl: activeTargetUrl,
      });
      return;
    }

    const proxyPort = options.getProxyPort();
    const proxyOrigin = `http://localhost:${proxyPort}`;
    const proxyOrigins = [
      `http://localhost:${proxyPort}`,
      `http://127.0.0.1:${proxyPort}`,
    ];

    const forwardHeaders: http.OutgoingHttpHeaders = {};
    for (const [rawKey, rawValue] of Object.entries(req.headers)) {
      if (rawValue === undefined) continue;
      const key = rawKey.toLowerCase();
      if (HOP_BY_HOP_HEADERS.has(key)) continue;

      if ((key === 'origin' || key === 'referer') && typeof rawValue === 'string') {
        forwardHeaders[key] = rewriteOriginHeader(
          rawValue,
          proxyOrigins,
          target.origin,
        );
        continue;
      }

      forwardHeaders[key] = rawValue;
    }

    forwardHeaders['host'] = target.host;
    // CRITICAL: request uncompressed upstream bodies so HTML injection never corrupts gzip/br payloads
    forwardHeaders['accept-encoding'] = 'identity';
    if (!forwardHeaders['x-forwarded-host'] && req.headers.host) {
      forwardHeaders['x-forwarded-host'] = req.headers.host;
    }
    if (!forwardHeaders['x-forwarded-proto']) {
      forwardHeaders['x-forwarded-proto'] = 'http';
    }

    const isHttps = target.protocol === 'https:';
    const requestFn = isHttps ? https.request : http.request;
    const targetPort =
      target.port.length > 0
        ? Number.parseInt(target.port, 10)
        : isHttps
          ? 443
          : 80;

    const reqOptions: https.RequestOptions = {
      protocol: target.protocol,
      hostname: target.hostname,
      port: targetPort,
      method: req.method ?? 'GET',
      path: req.url ?? '/',
      headers: forwardHeaders,
      timeout: timeoutMs,
      // Only relax TLS verification for self-signed local dev servers
      ...(isHttps && isLocalDevHostname(target.hostname)
        ? { rejectUnauthorized: false }
        : {}),
    };

    const proxyReq = requestFn(reqOptions, (proxyRes) => {
      const statusCode = proxyRes.statusCode ?? 502;
      const arsOrigin = `http://localhost:${options.getServerPort()}`;
      const sanitizedHeaders = sanitizeResponseHeaders(
        proxyRes.headers,
        target.origin,
        proxyOrigin,
        arsOrigin,
      );

      const contentType = String(proxyRes.headers['content-type'] ?? '').toLowerCase();
      const isHtml = contentType.includes('text/html');
      const isEmptyBodyStatus =
        statusCode === 204 ||
        statusCode === 304 ||
        (statusCode >= 100 && statusCode < 200);
      const shouldInject =
        isHtml && req.method !== 'HEAD' && !isEmptyBodyStatus;

      if (!shouldInject) {
        // Clear idle timeout once response headers arrive so SSE / long-poll streams stay alive
        proxyReq.setTimeout(0);
        proxyRes.socket?.setTimeout(0);
        res.writeHead(statusCode, sanitizedHeaders);
        proxyRes.pipe(res);
        return;
      }

      const chunks: Buffer[] = [];
      proxyRes.on('data', (chunk: Buffer | string) => {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
      });

      proxyRes.on('end', () => {
        const rawBuffer = Buffer.concat(chunks);
        const contentEncoding =
          typeof proxyRes.headers['content-encoding'] === 'string'
            ? proxyRes.headers['content-encoding']
            : undefined;
        const decodedBuffer = decompressBodyIfNeeded(rawBuffer, contentEncoding);
        const html = decodedBuffer.toString('utf8');
        const injected = injectOverlayScript(html, options.getServerPort());
        const outBuffer = Buffer.from(injected, 'utf8');

        delete sanitizedHeaders['content-encoding'];
        delete sanitizedHeaders['transfer-encoding'];
        sanitizedHeaders['content-length'] = String(outBuffer.byteLength);

        if (!res.headersSent) {
          res.writeHead(statusCode, sanitizedHeaders);
        }
        res.end(outBuffer);
      });

      proxyRes.on('error', (err) => {
        sendProxyErrorHtml(res, {
          title: '上游响应流中断',
          message: '读取目标服务器返回的 HTML 响应时连接意外中断。',
          targetUrl: activeTargetUrl,
          detail: err.message,
        });
      });
    });

    proxyReq.on('timeout', () => {
      proxyReq.destroy(
        new Error(`上游请求超时（${timeoutMs}ms）`),
      );
    });

    proxyReq.on('error', (err: NodeJS.ErrnoException) => {
      const code = err.code ? ` (${err.code})` : '';
      sendProxyErrorHtml(res, {
        title: '无法连接目标开发服务器',
        message:
          'ARS 代理无法连接到目标开发服务器，请确认应用已启动并正在监听所配置的地址与端口。',
        targetUrl: activeTargetUrl,
        detail: `${err.message}${code}`,
      });
    });

    res.on('close', () => {
      if (!res.writableEnded) {
        proxyReq.destroy();
      }
    });

    req.pipe(proxyReq);
  });

  // WebSocket / HMR upgrade passthrough via raw TCP/TLS tunnel
  server.on('upgrade', (req, clientSocket, head) => {
    if (!activeTargetUrl) {
      clientSocket.write(
        'HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
      );
      clientSocket.destroy();
      return;
    }

    let target: URL;
    try {
      target = new URL(activeTargetUrl);
    } catch {
      clientSocket.write(
        'HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
      );
      clientSocket.destroy();
      return;
    }

    const isHttps = target.protocol === 'https:';
    const targetPort =
      target.port.length > 0
        ? Number.parseInt(target.port, 10)
        : isHttps
          ? 443
          : 80;

    const proxyPort = options.getProxyPort();
    const proxyOrigins = [
      `http://localhost:${proxyPort}`,
      `http://127.0.0.1:${proxyPort}`,
    ];

    const upstreamSocket: net.Socket = isHttps
      ? tls.connect({
          host: target.hostname,
          port: targetPort,
          servername: target.hostname,
          // Only relax TLS verification for self-signed local dev servers
          rejectUnauthorized: !isLocalDevHostname(target.hostname),
        })
      : net.connect({
          host: target.hostname,
          port: targetPort,
        });

    trackSocket(clientSocket as net.Socket);
    trackSocket(upstreamSocket);

    const onConnect = () => {
      const requestLine = `${req.method ?? 'GET'} ${req.url ?? '/'} HTTP/1.1\r\n`;
      const headerLines: string[] = [];
      let hasHost = false;

      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const name = req.rawHeaders[i];
        const value = req.rawHeaders[i + 1];
        if (!name || value === undefined) continue;
        const lower = name.toLowerCase();
        if (lower === 'host') {
          headerLines.push(`Host: ${target.host}`);
          hasHost = true;
        } else if (lower === 'origin') {
          headerLines.push(
            `Origin: ${rewriteOriginHeader(value, proxyOrigins, target.origin)}`,
          );
        } else {
          headerLines.push(`${name}: ${value}`);
        }
      }

      if (!hasHost) {
        headerLines.push(`Host: ${target.host}`);
      }

      upstreamSocket.write(`${requestLine}${headerLines.join('\r\n')}\r\n\r\n`);
      if (head.length > 0) {
        upstreamSocket.write(head);
      }

      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    };

    if (isHttps) {
      upstreamSocket.once('secureConnect', onConnect);
    } else {
      upstreamSocket.once('connect', onConnect);
    }

    upstreamSocket.on('error', () => {
      if (!clientSocket.destroyed) {
        clientSocket.write(
          'HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',
        );
        clientSocket.destroy();
      }
    });

    clientSocket.on('error', () => {
      if (!upstreamSocket.destroyed) {
        upstreamSocket.destroy();
      }
    });

    clientSocket.on('close', () => {
      if (!upstreamSocket.destroyed) {
        upstreamSocket.destroy();
      }
    });

    upstreamSocket.on('close', () => {
      if (!clientSocket.destroyed) {
        clientSocket.destroy();
      }
    });
  });

  return { server, controller, destroyActiveSockets };
}
