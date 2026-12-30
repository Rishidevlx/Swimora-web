import type { IncomingMessage, ServerResponse } from 'node:http';

export interface SwimoraApiMiddlewareOptions {
  storePath?: string;
  staffPasscode?: string;
  sessionSecret?: string;
  allowFailureSimulation?: boolean;
}

export function createSwimoraApiMiddleware(
  options?: SwimoraApiMiddlewareOptions
): (req: IncomingMessage, res: ServerResponse, next?: () => void) => Promise<void>;
