import type { ReactNode } from 'react';

/**
 * Estados de região exigidos pela seção 5.2 do plano: loading/empty/error/
 * sem-permissão. `role`/`aria-live` tornam a mudança de estado anunciável
 * por leitor de tela sem exigir foco manual.
 */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ttx-region-state">
      <p className="ttx-region-state__title">{title}</p>
      {description && <p className="ttx-region-state__description">{description}</p>}
      {action}
    </div>
  );
}

export function ErrorState({
  title = 'Não foi possível carregar',
  description,
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="ttx-region-state ttx-region-state--error" role="alert">
      <p className="ttx-region-state__title">{title}</p>
      {description && <p className="ttx-region-state__description">{description}</p>}
      {action}
    </div>
  );
}

export function ForbiddenState({
  title = 'Sem permissão',
  description = 'Sua conta não tem acesso a este recurso.',
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="ttx-region-state ttx-region-state--forbidden" role="alert">
      <p className="ttx-region-state__title">{title}</p>
      <p className="ttx-region-state__description">{description}</p>
    </div>
  );
}

export function LoadingRegion({ label = 'Carregando…' }: { label?: string }) {
  return (
    <div className="ttx-loading-region" role="status" aria-live="polite">
      <span className="ttx-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
