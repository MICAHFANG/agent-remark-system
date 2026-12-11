import fs from 'node:fs';
import path from 'node:path';
import { openArsDb } from './db.js';
import { ArsWorkspaceNotFoundError } from './errors.js';
import { createArsRepository } from './repository.js';
import type { MetaRecord, TargetRecord } from './types.js';

export const ARS_DIR_NAME = '.ars';
export const ARS_DB_FILENAME = 'ars.db';
export const ARS_ATTACHMENTS_DIR_NAME = 'attachments';

export interface ArsWorkspacePaths {
  readonly workspaceRoot: string;
  readonly arsDir: string;
  readonly dbPath: string;
  readonly attachmentsDir: string;
}

export function getArsPaths(workspaceRoot: string): ArsWorkspacePaths {
  const resolvedRoot = path.resolve(workspaceRoot);
  const arsDir = path.join(resolvedRoot, ARS_DIR_NAME);
  return {
    workspaceRoot: resolvedRoot,
    arsDir,
    dbPath: path.join(arsDir, ARS_DB_FILENAME),
    attachmentsDir: path.join(arsDir, ARS_ATTACHMENTS_DIR_NAME),
  };
}

/**
 * Walks up from `startDir` (default `process.cwd()`) to filesystem root
 * looking for `<dir>/.ars/ars.db`, mirroring how Git locates `.git`.
 */
export function findArsRoot(startDir: string = process.cwd()): string | null {
  let current = path.resolve(startDir);
  while (true) {
    const candidateDb = path.join(current, ARS_DIR_NAME, ARS_DB_FILENAME);
    if (fs.existsSync(candidateDb) && fs.statSync(candidateDb).isFile()) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export function requireArsRoot(startDir: string = process.cwd()): string {
  const root = findArsRoot(startDir);
  if (!root) {
    throw new ArsWorkspaceNotFoundError(path.resolve(startDir));
  }
  return root;
}

function findGitRoot(startDir: string): string | null {
  let current = path.resolve(startDir);
  while (true) {
    const candidateGit = path.join(current, '.git');
    if (fs.existsSync(candidateGit)) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

function ensureArsGitignore(workspaceRoot: string): boolean {
  const gitRoot = findGitRoot(workspaceRoot);
  if (!gitRoot) {
    return false;
  }

  const gitignorePath = path.join(workspaceRoot, '.gitignore');
  const existing = fs.existsSync(gitignorePath)
    ? fs.readFileSync(gitignorePath, 'utf8')
    : '';

  const lines = existing.split(/\r?\n/).map((line) => line.trim());
  const alreadyIgnored = lines.some(
    (line) => line === '.ars' || line === '.ars/' || line === '/.ars' || line === '/.ars/',
  );
  if (alreadyIgnored) {
    return false;
  }

  const prefix =
    existing.length === 0 ? '' : existing.endsWith('\n') ? '' : '\n';
  fs.writeFileSync(gitignorePath, `${existing}${prefix}.ars/\n`, 'utf8');
  return true;
}

export interface InitArsWorkspaceOptions {
  workspaceRoot?: string;
  targetUrl?: string | null;
  keepTracked?: boolean;
}

export interface InitArsWorkspaceResult {
  readonly paths: ArsWorkspacePaths;
  readonly alreadyInitialized: boolean;
  readonly gitignoreUpdated: boolean;
  readonly meta: MetaRecord;
  readonly webTarget: TargetRecord | null;
}

export function initArsWorkspace(
  options: InitArsWorkspaceOptions = {},
): InitArsWorkspaceResult {
  const paths = getArsPaths(options.workspaceRoot ?? process.cwd());
  const alreadyInitialized = fs.existsSync(paths.dbPath);

  fs.mkdirSync(paths.arsDir, { recursive: true });
  fs.mkdirSync(paths.attachmentsDir, { recursive: true });

  const arsDb = openArsDb(paths.dbPath, {
    workspacePath: paths.workspaceRoot,
    targetUrl: options.targetUrl,
  });

  try {
    const repo = createArsRepository(arsDb, paths.attachmentsDir);
    const meta = repo.getMeta();
    const effectiveTargetUrl = options.targetUrl ?? meta.targetUrl;
    const webTarget = effectiveTargetUrl
      ? repo.ensureWebTarget(effectiveTargetUrl)
      : null;

    const gitignoreUpdated = options.keepTracked
      ? false
      : ensureArsGitignore(paths.workspaceRoot);

    return {
      paths,
      alreadyInitialized,
      gitignoreUpdated,
      meta,
      webTarget,
    };
  } finally {
    arsDb.close();
  }
}
