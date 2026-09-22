import type { AuthContext } from '@fintech-titans/domain';
import type { RequestSession } from './session.js';

declare module 'fastify' {
  interface FastifyRequest {
    betterAuthSession?: RequestSession;
    authContext?: AuthContext;
  }
}
