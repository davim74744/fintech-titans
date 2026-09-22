import { fromNodeHeaders } from 'better-auth/node';
import type { FastifyRequest } from 'fastify';
import { auth } from './auth-config.js';

export async function getRequestSession(request: FastifyRequest) {
  return auth.api.getSession({ headers: fromNodeHeaders(request.raw.headers) });
}

export type RequestSession = Awaited<ReturnType<typeof getRequestSession>>;
