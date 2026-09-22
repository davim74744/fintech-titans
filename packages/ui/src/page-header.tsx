import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="ttx-page-header">
      <div>
        <h1 className="ttx-page-header__title">{title}</h1>
        {description && <p className="ttx-page-header__description">{description}</p>}
      </div>
      {actions && <div className="ttx-page-header__actions">{actions}</div>}
    </div>
  );
}
