/**
 * `packages/ui` não depende de nenhum router (design system agnóstico) —
 * quem monta a navegação (apps/panel, com react-router) usa esta função para
 * decidir a className do link ativo/inativo, mantendo o visual centralizado
 * aqui.
 */
export function navLinkClassName(active: boolean): string {
  return active ? 'ttx-nav-link ttx-nav-link--active' : 'ttx-nav-link';
}

export function NavSectionTitle({ children }: { children: string }) {
  return <p className="ttx-nav-section-title">{children}</p>;
}
