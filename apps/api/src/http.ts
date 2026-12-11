import { randomUUID } from 'node:crypto';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { Prisma } from '@lifeos/db';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }

  readonly status: number;
  readonly code: string;
}

export const identifyRequest: RequestHandler = (request, response, next) => {
  const requestId = randomUUID();
  const started = performance.now();
  response.setHeader('X-Request-Id', requestId);
  response.on('finish', () => {
    console.info(JSON.stringify({
      event: 'request.finished',
      requestId,
      method: request.method,
      status: response.statusCode,
      durationMs: Math.round(performance.now() - started),
    }));
  });
  next();
};

export const handleError: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) return next(error);
  const requestId = response.getHeader('X-Request-Id');
  if (error instanceof HttpError) {
    response.status(error.status).json({ code: error.code, requestId });
  } else if (error instanceof ZodError || error.type === 'entity.parse.failed') {
    response.status(400).json({ code: 'INVALID_INPUT', requestId });
  } else if (error.type === 'entity.too.large') {
    response.status(413).json({ code: 'PAYLOAD_TOO_LARGE', requestId });
  } else if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    response.status(409).json({ code: 'CONFLICT', requestId });
  } else {
    console.error(JSON.stringify({ level: 'error', event: 'request.failed', requestId }));
    response.status(500).json({ code: 'INTERNAL_ERROR', requestId });
  }
};
