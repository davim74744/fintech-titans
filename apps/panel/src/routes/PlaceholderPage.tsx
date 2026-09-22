import { EmptyState, PageHeader } from '@fintech-titans/ui';

/** Telas cujo backend ainda não existe (T11 transações, T07/T08 saldo, T13+ configurações). */
export function PlaceholderPage({ title, description }: { title: string; description: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState title="Ainda não implementado" description={description} />
    </>
  );
}
