import { Button, EmptyState, ErrorState, LoadingRegion, PageHeader } from '@fintech-titans/ui';
import { useCreate, useList, useOne } from '@refinedev/core';
import { type FormEvent, useState } from 'react';
import { useOutletContext } from 'react-router';
import type { PanelOutletContext } from './ProtectedLayout.js';

interface Store {
  id: string;
  name: string;
  organizationId: string;
}

export function DashboardPage() {
  const { activeOrganizationId } = useOutletContext<PanelOutletContext>();

  if (!activeOrganizationId) {
    return <CreateOrganization />;
  }

  return <OrganizationDashboard organizationId={activeOrganizationId} />;
}

/** Onboarding (seção 2 do plano): usuário sem organização ainda cria a primeira aqui mesmo. */
function CreateOrganization() {
  const { mutate: create, mutation } = useCreate();
  const { isPending, error } = mutation;
  const [name, setName] = useState('');

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    create(
      { resource: 'organizations', values: { name } },
      { onSuccess: () => window.location.reload() },
    );
  }

  return (
    <>
      <PageHeader title="Minha loja" />
      <EmptyState
        title="Você ainda não tem uma organização"
        description="Crie a primeira organização para começar a operar sua loja."
        action={
          <form className="ttx-inline-form" onSubmit={onSubmit}>
            <div className="ttx-field">
              <label htmlFor="org-name">Nome da organização</label>
              <input
                id="org-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Criando…' : 'Criar organização'}
            </Button>
          </form>
        }
      />
      {error && (
        <ErrorState description={error instanceof Error ? error.message : 'Erro desconhecido'} />
      )}
    </>
  );
}

function OrganizationDashboard({ organizationId }: { organizationId: string }) {
  const { query: orgQuery, result: organization } = useOne<{ id: string; name: string }>({
    resource: 'organizations',
    id: organizationId,
  });
  const {
    query: storesQuery,
    result: { data: stores },
  } = useList<Store>({ resource: 'stores', meta: { organizationId } });
  const { mutate: createStore, mutation: createStoreMutation } = useCreate<Store>();
  const creatingStore = createStoreMutation.isPending;
  const [storeName, setStoreName] = useState('');

  function onCreateStore(event: FormEvent) {
    event.preventDefault();
    createStore(
      { resource: 'stores', values: { name: storeName }, meta: { organizationId } },
      {
        onSuccess: () => {
          setStoreName('');
          storesQuery.refetch();
        },
      },
    );
  }

  return (
    <>
      <PageHeader
        title={orgQuery.isLoading ? 'Minha loja' : (organization?.name ?? 'Minha loja')}
        description="Lojas da organização ativa."
      />

      <form className="ttx-inline-form" onSubmit={onCreateStore}>
        <div className="ttx-field">
          <label htmlFor="store-name">Nova loja</label>
          <input
            id="store-name"
            required
            value={storeName}
            onChange={(e) => setStoreName(e.target.value)}
          />
        </div>
        <Button type="submit" disabled={creatingStore}>
          {creatingStore ? 'Criando…' : 'Criar loja'}
        </Button>
      </form>

      {storesQuery.isLoading && <LoadingRegion label="Carregando lojas…" />}
      {storesQuery.isError && <ErrorState description="Não foi possível carregar as lojas." />}
      {storesQuery.isSuccess && stores.length === 0 && (
        <EmptyState
          title="Nenhuma loja ainda"
          description="Crie a primeira loja desta organização acima."
        />
      )}
      {storesQuery.isSuccess && stores.length > 0 && (
        <div className="ttx-table-wrap">
          <table className="ttx-table">
            <thead>
              <tr>
                <th>Loja</th>
                <th>ID</th>
              </tr>
            </thead>
            <tbody>
              {stores.map((store) => (
                <tr key={store.id}>
                  <td>{store.name}</td>
                  <td>{store.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
