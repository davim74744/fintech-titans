import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import type { ReactNode } from 'react';

/**
 * Wrapper fino sobre as primitivas do Base UI (não Radix — ver seção 5.1 do
 * plano: a integração shadcn publicada pelo Refine assume Radix, não podemos
 * presumir equivalência). Estilo/tokens ficam para T06; isto só prova que a
 * composição `Dialog.Root/Trigger/Portal/Backdrop/Popup` do Base UI tipa e
 * renderiza dentro do painel (spike de T01).
 */
export function Dialog({
  trigger,
  title,
  children,
}: {
  trigger: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <BaseDialog.Root>
      <BaseDialog.Trigger>{trigger}</BaseDialog.Trigger>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop />
        <BaseDialog.Popup>
          <BaseDialog.Title>{title}</BaseDialog.Title>
          {children}
          <BaseDialog.Close>Fechar</BaseDialog.Close>
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
