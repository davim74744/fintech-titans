/**
 * Componentes estilo Base UI/shadcn e tokens de design (T06, seção 5.2).
 * Componentes são gerados com o CLI do shadcn tendo as primitivas do Base UI
 * como alvo, e versionados aqui como código próprio — não componentes Radix
 * simplesmente reexportados. Cores/raios/espaçamento de verdade vivem em
 * `styles.css` (variáveis CSS, ver "exports" no package.json); os valores
 * abaixo espelham a mesma escala só para uso em cálculo JS eventual (ex.:
 * `@dnd-kit`), nunca como fonte alternativa de cor.
 */

export const tokens = {
  spacing: [4, 8, 12, 16, 24, 32] as const,
  radius: { sm: 8, md: 12, lg: 20 },
  touchTargetPx: 44,
};

export { AppShell } from './app-shell.js';
export { Button, type ButtonVariant } from './button.js';
export { Dialog } from './dialog.js';
export { NavSectionTitle, navLinkClassName } from './nav-link.js';
export { PageHeader } from './page-header.js';
export { EmptyState, ErrorState, ForbiddenState, LoadingRegion } from './region-states.js';
export { StatusBadge, type StatusTone } from './status-badge.js';
