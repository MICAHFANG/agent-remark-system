import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAdaptorServer, type ServerType } from '@hono/node-server';
import {
  ArsValidationError,
  openArsWorkspace,
  type RunningArsServer,
  type StartArsServerOptions,
} from '@ars/core';
import { createArsApp, type CreateArsAppOptions } from './app.js';
import {
  buildOverlayScriptTag,
  createProxyServer,
  injectOverlayScript,
  renderProxyErrorPage,
  stripFrameAncestorsFromCsp,
  type ArsProxyServer,
  type CreateProxyServerOptions,
  type ProxyController,
} from './proxy.js';

export const DEFAULT_SERVER_PORT = 4321;
export const DEFAULT_PROXY_PORT = 4322;

export interface StartArsServerExtendedOptions extends StartArsServerOptions {
  overlayBundlePath?: string;
  webDistDir?: string;
  upstreamTimeoutMs?: number;
}

function listenServer(
  server: http.Server | ServerType,
  port: number,
  host = '127.0.0.1',
): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        resolve((addr as AddressInfo).port);
      } else {
        resolve(port);
      }
    };

    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function closeServer(
  server: http.Server | ServerType,
  beforeClose?: () => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    beforeClose?.();
    if (!server.listening) {
      resolve();
      return;
    }
    server.close((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
    const maybeHttpServer = server as http.Server;
    if (typeof maybeHttpServer.closeAllConnections === 'function') {
      maybeHttpServer.closeAllConnections();
    }
  });
}

function validateOptionalTargetUrl(rawUrl: string | null | undefined): void {
  if (rawUrl === undefined || rawUrl === null) return;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ArsValidationError(`Invalid targetUrl: "${rawUrl}".`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ArsValidationError(
      `targetUrl must use http:// or https:// protocol (got "${parsed.protocol}").`,
    );
  }
}

export async function startArsServer(
  options: StartArsServerExtendedOptions,
): Promise<RunningArsServer> {
  const requestedPort = options.port ?? DEFAULT_SERVER_PORT;
  const requestedProxyPort = options.proxyPort ?? DEFAULT_PROXY_PORT;

  validateOptionalTargetUrl(options.targetUrl);

  const ws = openArsWorkspace(options.workspaceRoot);

  let boundServerPort = requestedPort;
  let boundProxyPort = requestedProxyPort;

  let httpServer: ServerType | null = null;
  let proxyServer: ArsProxyServer | null = null;

  try {
    let meta = ws.repo.getMeta();
    if (options.targetUrl !== undefined) {
      meta = ws.repo.updateTargetUrl(options.targetUrl);
      if (options.targetUrl !== null) {
        ws.repo.ensureWebTarget(options.targetUrl);
      }
    }

    proxyServer = createProxyServer({
      initialTargetUrl: meta.targetUrl,
      getServerPort: () => boundServerPort,
      getProxyPort: () => boundProxyPort,
      upstreamTimeoutMs: options.upstreamTimeoutMs,
    });

    const app = createArsApp({
      repo: ws.repo,
      paths: ws.paths,
      proxyController: proxyServer.controller,
      getServerPort: () => boundServerPort,
      getProxyPort: () => boundProxyPort,
      overlayBundlePath: options.overlayBundlePath,
      webDistDir: options.webDistDir,
    });

    httpServer = createAdaptorServer({
      fetch: app.fetch,
    });

    boundServerPort = await listenServer(httpServer, requestedPort);
    boundProxyPort = await listenServer(proxyServer.server, requestedProxyPort);

    let closed = false;
    const close = async (): Promise<void> => {
      if (closed) return;
      closed = true;
      const tasks: Promise<void>[] = [];
      if (httpServer) {
        tasks.push(closeServer(httpServer));
      }
      if (proxyServer) {
        const ps = proxyServer;
        tasks.push(closeServer(ps.server, () => ps.destroyActiveSockets()));
      }
      await Promise.allSettled(tasks);
      ws.close();
    };

    return {
      serverPort: boundServerPort,
      proxyPort: boundProxyPort,
      serverUrl: `http://localhost:${boundServerPort}`,
      proxyUrl: `http://localhost:${boundProxyPort}`,
      close,
    };
  } catch (err) {
    await Promise.allSettled([
      httpServer ? closeServer(httpServer) : Promise.resolve(),
      proxyServer
        ? closeServer(proxyServer.server, () =>
            proxyServer?.destroyActiveSockets(),
          )
        : Promise.resolve(),
    ]);
    ws.close();
    throw err;
  }
}

export {
  createArsApp,
  createProxyServer,
  buildOverlayScriptTag,
  injectOverlayScript,
  stripFrameAncestorsFromCsp,
  renderProxyErrorPage,
  type CreateArsAppOptions,
  type CreateProxyServerOptions,
  type ArsProxyServer,
  type ProxyController,
};
