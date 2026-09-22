import type {
  BaseRecord,
  CreateResponse,
  DataProvider,
  GetListResponse,
  GetOneResponse,
} from '@refinedev/core';
import { apiFetch } from './api.js';

/**
 * Só implementa o que existe de verdade no backend hoje (T04/T05):
 * organizações e lojas. Nada de simular sucesso para recursos que ainda não
 * têm rota — as telas de transações/saldo (T11/T12) trazem seu próprio
 * provider quando os endpoints existirem, em vez de um stub genérico aqui.
 *
 * Cada método declara seu próprio `<TData>` (igual à assinatura genérica que
 * `DataProvider` exige) e faz `as unknown as GetXResponse<TData>` no
 * retorno: nós só temos os shapes concretos que a API realmente devolve, e
 * não há como o TS provar isso para um `TData` decidido por quem chama o
 * hook — é o padrão pragmático de providers Refine.
 */
export const dataProvider: DataProvider = {
  getApiUrl: () => '/api',

  async getList<TData extends BaseRecord = BaseRecord>({
    resource,
    meta,
  }: Parameters<DataProvider['getList']>[0]): Promise<GetListResponse<TData>> {
    if (resource === 'stores') {
      const organizationId = meta?.organizationId as string | undefined;
      if (!organizationId) throw new Error('getList("stores") exige meta.organizationId');
      const stores = await apiFetch<{ id: string; name: string; organizationId: string }[]>(
        `/api/organizations/${organizationId}/stores`,
      );
      return { data: stores, total: stores.length } as unknown as GetListResponse<TData>;
    }
    throw new Error(`dataProvider.getList: recurso não suportado "${resource}"`);
  },

  async getOne<TData extends BaseRecord = BaseRecord>({
    resource,
    id,
    meta,
  }: Parameters<DataProvider['getOne']>[0]): Promise<GetOneResponse<TData>> {
    if (resource === 'organizations') {
      const organization = await apiFetch<{ id: string; name: string }>(`/api/organizations/${id}`);
      return { data: organization } as unknown as GetOneResponse<TData>;
    }
    throw new Error(
      `dataProvider.getOne: recurso não suportado "${resource}" (meta=${JSON.stringify(meta)})`,
    );
  },

  async create<TData extends BaseRecord = BaseRecord>({
    resource,
    variables,
    meta,
  }: Parameters<DataProvider['create']>[0]): Promise<CreateResponse<TData>> {
    if (resource === 'organizations') {
      const organization = await apiFetch<{ id: string; name: string }>('/api/organizations', {
        method: 'POST',
        body: JSON.stringify(variables),
      });
      return { data: organization } as unknown as CreateResponse<TData>;
    }
    if (resource === 'stores') {
      const organizationId = meta?.organizationId as string | undefined;
      if (!organizationId) throw new Error('create("stores") exige meta.organizationId');
      const store = await apiFetch<{ id: string; name: string; organizationId: string }>(
        `/api/organizations/${organizationId}/stores`,
        { method: 'POST', body: JSON.stringify(variables) },
      );
      return { data: store } as unknown as CreateResponse<TData>;
    }
    throw new Error(`dataProvider.create: recurso não suportado "${resource}"`);
  },

  async update() {
    throw new Error('dataProvider.update: nenhum recurso com edição implementada ainda');
  },

  async deleteOne() {
    throw new Error('dataProvider.deleteOne: nenhum recurso com exclusão implementada ainda');
  },
};
