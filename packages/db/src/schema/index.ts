/**
 * Schema Drizzle, agrupado como na seção 11 do plano: identidade, integração,
 * checkout, financeiro, contabilidade, mensageria, notificações,
 * marca/domínios, operação, plataforma. Os demais grupos entram a partir de
 * T07 (ledger) e das tarefas correspondentes — só "identidade" existe até T04.
 */
export * from './auth.js';
export * from './email.js';
export * from './events.js';
export * from './identity.js';
export * from './ledger.js';
export * from './notifications.js';
export * from './payouts.js';
export * from './roles.js';
export * from './settings.js';
