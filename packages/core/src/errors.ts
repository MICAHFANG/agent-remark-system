export class ArsError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
  }
}

export class ArsWorkspaceNotFoundError extends ArsError {
  constructor(startDir: string) {
    super(
      'WORKSPACE_NOT_FOUND',
      `No ARS workspace (.ars/ars.db) found in "${startDir}" or any parent directory. Run "ars init" in your project root first.`,
      { startDir },
    );
  }
}

export class ArsValidationError extends ArsError {
  constructor(message: string, details?: unknown) {
    super('VALIDATION_ERROR', message, details);
  }
}

export class ArsSecurityError extends ArsError {
  constructor(message: string, details?: unknown) {
    super('SECURITY_ERROR', message, details);
  }
}

export class ArsNotFoundError extends ArsError {
  constructor(message: string, details?: unknown) {
    super('NOT_FOUND', message, details);
  }
}

export class ArsLimitExceededError extends ArsError {
  constructor(message: string, details?: unknown) {
    super('LIMIT_EXCEEDED', message, details);
  }
}
