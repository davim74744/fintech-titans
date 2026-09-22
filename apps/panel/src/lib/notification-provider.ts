import type { NotificationProvider } from '@refinedev/core';
import { type ExternalToast, toast } from 'sonner';

/**
 * Adapta o `open`/`close` que o Refine chama internamente (ex: `useLogin`
 * em erro/sucesso) para o Sonner — seção 3.1 do plano: Sonner é só feedback
 * local, sem histórico (a central de notificações persistente é outra
 * tabela, T19).
 */
export const notificationProvider: NotificationProvider = {
  open: ({ key, message, description, type }) => {
    const options: ExternalToast = {};
    if (key !== undefined) options.id = key;
    if (description !== undefined) options.description = description;
    if (type === 'success') {
      toast.success(message, options);
    } else if (type === 'error') {
      toast.error(message, options);
    } else {
      toast(message, options);
    }
  },
  close: (key) => {
    toast.dismiss(key);
  },
};
