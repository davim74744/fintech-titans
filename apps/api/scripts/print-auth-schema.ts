/**
 * Introspecção do schema exigido pelo Better Auth + plugins habilitados
 * (two-factor, passkey), usando `getSchema()` do MESMO pacote/versão que o
 * app usa em runtime (ver comentário em src/auth/auth-config.ts — a CLI
 * oficial está desalinhada). Rodar com `pnpm --filter @fintech-titans/api
 * exec tsx scripts/print-auth-schema.ts` e usar a saída para escrever
 * packages/db/src/schema/auth.ts à mão, com Drizzle.
 */
import { getSchema } from 'better-auth/db';
import { authOptions } from '../src/auth/auth-config.js';

const schema = getSchema(authOptions);
console.log(JSON.stringify(schema, null, 2));
