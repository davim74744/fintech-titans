# Titans — login rápido com passkey

Pesquisa técnica e especificação incremental. Consulta às fontes oficiais: 21/09/2026.

Este documento **substitui o escopo anterior de passkeys** (a tentativa registrada em `docs/plan.md`, seção 5.3B, que foi implementada, testada com dispositivo real e revertida na mesma sessão por não completar a cerimônia WebAuthn de ponta a ponta). A finalidade agora é cadastro e login principal sem e-mail/senha, com confirmação nativa. Remover do plano de passkeys as tarefas financeiras e a instrução anterior de bloquear o login por passkey. **Não alterar funcionalidades financeiras existentes.**

## 1. Parecer e recomendação

Viável. O usuário entra pelo método existente, cadastra a passkey nas configurações e, nos próximos acessos, usa "Entrar com passkey". Após escolha da credencial, quando necessária, e confirmação no autenticador, o backend identifica a conta e cria a sessão normal. O clique isolado não autentica.

Recomendo o plugin oficial do Better Auth, integrado ao auth client e à sessão existentes. Não há necessidade demonstrada de adicionar uma implementação independente de SimpleWebAuthn para este escopo. Sua documentação serve para verificar os requisitos criptográficos do plugin, que já o utiliza.

Política definida pelo usuário:

| Método | Fluxo desejado |
| --- | --- |
| Senha | Preservar todas as proteções atuais, incluindo TOTP quando aplicável. |
| Passkey | Credencial válida com verificação local obrigatória; sem senha ou TOTP adicional nesse login. |
| Gerenciamento de credenciais | Exigir confirmação explícita recente para adicionar/remover, independentemente da sessão aberta. |

**Não alterar `twoFactorEnabled` para permitir passkeys.** O Better Auth documenta que seu 2FA padrão incide nos logins por credenciais, enquanto passkey não recebe essa etapa por padrão. Isso é compatível com o objetivo; hooks locais ou regras administrativas ainda precisam ser inspecionados. *(Fonte: Better Auth — 2FA)*

"Sem etapa adicional de MFA" descreve a experiência. Não significa desativar a verificação do autenticador: posse da credencial e desbloqueio por PIN/biometria continuam necessários na política proposta.

## 2. Base verificada e pendências de ambiente

Não houve acesso ao código de aplicação, lockfile ou schema da Titans nesta pesquisa. Login concluído e stack são informações fornecidas pelo usuário. Não foram executados testes, instalações ou migrations. Todos os nomes de módulos abaixo são responsabilidades propostas, não arquivos inspecionados.

Documentação consultada: Better Auth com rótulo 1.7.5; SimpleWebAuthn com rótulo 14.0.x; WebAuthn Level 3 publicado na página oficial. Esses rótulos não comprovam as versões instaladas e não autorizam atualização automática.

**Primeira tarefa obrigatória:** identificar versões reais de Better Auth, plugin passkey, adapter Drizzle, Node e bibliotecas cliente; examinar a fonte instalada dos endpoints de cadastro e login, verificadores e criação de sessão. Esta entrega não certifica comportamento de uma versão que não foi inspecionada.

### APIs oficiais documentadas

| Responsabilidade | API documentada |
| --- | --- |
| Plugin servidor | `passkey` de `@better-auth/passkey` |
| Plugin cliente | `passkeyClient` de `@better-auth/passkey/client` |
| Cadastrar | `authClient.passkey.addPasskey({ name, authenticatorAttachment: "platform" })` |
| Entrar | `authClient.signIn.passkey()` |
| Listar | `authClient.passkey.listUserPasskeys()` |
| Renomear | `authClient.passkey.updatePasskey({ id, name })` |
| Excluir | `authClient.passkey.deletePasskey({ id })` |

A página oficial também documenta tabela `passkey`, configuração `rpID`, `rpName`, `origin` e `authenticatorSelection`. Cadastro normalmente exige sessão. Os exemplos são referência da documentação atual, não código validado no projeto. **Não ativar cadastro pré-autenticado nem criar uma conta nova nessa cerimônia.** *(Fonte: Better Auth — passkeys)*

Usar o método cliente oficial para a sequência completa, sem presumir que o nome da operação equivale a um único endpoint HTTP. Inventariar rotas efetivamente expostas pela versão instalada para aplicar proteção a todas elas.

## 3. Configuração e garantia de verificação

Configuração conceitual de cadastro a adaptar ao plugin instalado:

```ts
// Ilustrativo: adicionar ao plugin existente, sem substituir a configuração de auth.
authenticatorSelection: {
  authenticatorAttachment: "platform",
  residentKey: "required",
  userVerification: "required"
}
```

`platform` seleciona o autenticador da plataforma na criação. `residentKey: "required"` solicita credencial descobrível, necessária ao fluxo escolhido sem identificação prévia. Não significa exclusividade de hardware. A autenticação também precisa solicitar `userVerification: "required"`; não presumir que a configuração de cadastro é automaticamente propagada.

**Critério de liberação:** a verificação do servidor deve exigir UV tanto no cadastro quanto no login. No SimpleWebAuthn isso corresponde à validação com `requireUserVerification: true`, além da solicitação ao navegador. A documentação apresenta exemplos que permitem UV opcional: não copiá-los para esta política. *(Fonte: SimpleWebAuthn — passkeys)*

No plugin instalado, conferir onde esse requisito é passado ao verificador e criar teste de resposta válida sem UV. Se a opção pública não o garantir, usar extensão oficial comprovada ou atualização compatível e revisada. **Não simular a garantia com um campo enviado pelo frontend nem liberar o recurso até resolver a lacuna.** Implementação criptográfica própria não é a solução padrão.

Não exigir atestação identificadora sem requisito concreto. Não tentar impor Face ID exclusivamente: PIN e outros métodos admitidos pelo autenticador podem satisfazer UV.

## 4. Como o login encontra a conta

1. Sem sessão, a página oferece o botão. Não solicita e-mail antecipadamente.
2. O plugin prepara desafio de autenticação e opções associadas à tentativa do navegador.
3. A seleção não é limitada por um usuário ainda desconhecido: utilizar o fluxo descobrível oficial, com `allowCredentials` omitido ou vazio conforme a biblioteca.
4. O autenticador apresenta as credenciais disponíveis para o RP; várias contas podem gerar seleção.
5. A resposta fornece identificador da credencial, `userHandle` e prova assinada.
6. O servidor resolve a credencial cadastrada, confere a associação do usuário e verifica a prova antes de emitir sessão.

Credential ID localiza a credencial; user handle é o identificador WebAuthn da conta, não o nome visível nem uma alegação de e-mail confiável. No fluxo sem identificação prévia, validar o user handle exigido e sua correspondência. A verificação inclui challenge, assinatura, origin, RP ID e flags necessárias. *(Fonte: W3C — WebAuthn)*

**Nunca cadastrar automaticamente uma conta quando a credencial não for conhecida.** Não vincular contas por nome/e-mail retornado pelo cliente. Uma passkey legítima da conta B selecionada na tela de login entra em B; não é falha por existir uma conta A digitada anteriormente. Inconsistência entre credencial de B e user handle de A deve falhar.

Depois da autenticação, verificar situação da conta e aplicar as regras existentes. Se houver várias lojas, usar o seletor/contexto atual. Passkey autentica o usuário; não concede role nem acesso a qualquer tenant.

## 5. Cadastro e gerenciamento seguros

### Cadastro inicial

Fluxo proposto: sessão completa → reconfirmação explícita → clique "Ativar passkey" → cerimônia nativa → validação/persistência → lista atualizada e notificação.

Uma sessão roubada não deve bastar. Para contas por senha, reutilizar a verificação de senha existente e exigir TOTP atual quando habilitado. Cookie de "lembrar dispositivo" não dispensa essa confirmação de gerenciamento. Não apenas conferir se a sessão tem poucos minutos: um cookie recém-roubado também pode ser recente.

Se houver mecanismo existente de autenticação recente que registra uma prova explícita adequada, reutilizá-lo (ver `apps/api/src/auth/mfa-elevation.ts` e `POST /platform/elevate` — já existem no projeto e fazem algo equivalente para ações de plataforma). Caso contrário, propor uma autorização de gerenciamento curta, de uso único e vinculada à sessão, usuário e finalidade. Prazo inicial sugerido: cinco minutos; é decisão de produto para validar, não regra universal.

Aplicar esse requisito nas rotas reais de geração e conclusão do cadastro; revalidar antes de persistir. Não confiar na proteção da página ou em um wrapper se o endpoint original continuar acessível.

### Outras operações

| Operação | Política proposta |
| --- | --- |
| Listar | Sessão completa; somente credenciais do titular. |
| Renomear | Sessão, propriedade, tamanho limitado e renderização como texto. |
| Adicionar | Mesma reconfirmação forte do cadastro inicial. |
| Excluir | Reconfirmação, propriedade e revogação efetiva no servidor. |
| Excluir a última | Permitido após confirmar que senha/recuperação continuam disponíveis; explicar que login rápido deixará de funcionar. |

Para esta versão, reconfirmar gerenciamento pelo caminho de senha/TOTP existente evita introduzir uma nova API própria de step-up com passkey. Isso ocorre nas configurações de segurança, não em cada login rápido.

Cadastro vincula o usuário obtido da sessão completa, nunca `userId` arbitrário do body. Uma sessão pendente de TOTP não habilita gerenciamento. Após cadastro, evitar troca inesperada da sessão ou vinculação à conta errada em caso de duas abas.

## 6. Sessão, bloqueios e proteção de endpoints

Usar a sessão normal do Better Auth, com cookies, expiração, atualização e logout existentes. Não emitir JWT paralelo nem armazenar token em `localStorage`. Cache de sessão deve respeitar a estratégia de revogação atual; não presumir efeito imediato se houver cache sem invalidação. *(Fonte: Better Auth — sessões)*

Decisões propostas:

- Bloqueios de conta, exclusão, suspensão e requisitos comuns de acesso devem valer antes da emissão de uma sessão utilizável e nos guards posteriores.
- Requisitos específicos de e-mail verificado ou onboarding não podem desaparecer porque mudou o método de autenticação.
- Preservar o prazo atual; não interpretar passkey como pedido automático de sessão permanente ou confiança por sete dias.
- Registrar método de autenticação no servidor, quando necessário, sem fingir que houve TOTP. Guards não devem decidir somente por `twoFactorEnabled` ou flag local.
- Avaliar hooks comuns de criação de sessão e regras administrativas. Se admin exigir TOTP em qualquer método, registrar conflito e manter passkey indisponível para essa role até ajustar a política; não enfraquecer regra silenciosamente.

Hooks oficiais permitem lógica em torno de endpoints. Confirmar o ponto real de execução e tratar respostas de falha/etapas intermediárias corretamente; um hook depois de emitir cookie pode ser tarde demais para bloquear login. *(Fonte: Better Auth — hooks)*

### Requisitos a testar em todas as entradas

- HTTPS, cookies seguros e proteção CSRF/Origin apropriada inclusive no login para evitar login CSRF;
- CORS restrito quando frontend/API tiverem origens distintas;
- challenge imprevisível, curta validade no servidor, associação à tentativa e uso único;
- cadastro e login não aceitam desafios intercambiáveis;
- limites de payload e frequência de emissão/verificação; antes de identificar conta usar limites de origem/rede contextualizados, depois também de conta;
- mensagens genéricas para credencial desconhecida/conta indisponível;
- duas abas ou verificações simultâneas não reutilizam challenge; se o plugin só comportar uma cerimônia por cookie, interromper a anterior com erro recuperável, sem associação errada;
- revogação de credencial deve ser observada antes da aceitação de login.

Não inventar novas rotas públicas para a mesma função. Adaptações de política ficam nos pontos oficiais confirmados; dependência nova somente com justificativa.

## 7. Dados e mudanças mínimas

Usar a tabela prevista pelo plugin, com relação ao usuário existente (`packages/db/src/schema/auth.ts` já tem `passkey` — conferir se o schema atual cobre tudo que esta versão do plugin precisa, sem presumir). O cadastro precisa guardar chave pública, identificador da credencial e metadados no formato que a versão espera. **Não armazenar chave privada, biometria ou PIN.** Proteger integridade e acesso aos registros.

Revisar constraints de unicidade do identificador e relação ao usuário, índices de consulta, exclusão e metadados disponíveis. Último uso/auditoria podem ser extensões pequenas; não duplicar a base de credenciais. Não reimplementar contadores com incremento obrigatório universal: sincronização e autenticadores com contador zero precisam de tratamento compatível com a biblioteca.

O adapter Drizzle possui fluxo de geração de schema e migrations pelo Drizzle Kit. Preservar o adapter já instalado; não substituir imports ou usar CLI `latest` sem conferir compatibilidade (ver nota em `apps/api/src/auth/auth-config.ts` sobre não usar a CLI oficial por desalinhamento de versão). Gerar e revisar migration incremental quando começar a implementação, sem regenerar tabelas existentes destrutivamente. *(Fonte: Better Auth — Drizzle)*

Mudanças esperadas: configuração do plugin no servidor; plugin no auth client atual; migration de credenciais; política de gerenciamento/bloqueios; botão de login; seção de segurança; integração com finalização da sessão e testes. Não há necessidade neste escopo de filas, SSE ou serviços financeiros.

## 8. Dispositivos, sincronização e domínio

| Ambiente | Experiência esperada | Limite a comunicar |
| --- | --- | --- |
| iPhone/Safari | Face ID, Touch ID ou código conforme sistema | Pode haver seleção de conta/provedor; sincronização Apple é possível. |
| Android/Chrome | Biometria ou desbloqueio admitido pelo provedor | Configuração, fabricante e versão influenciam a interface. |
| Windows/Edge | Windows Hello/provedor compatível, com PIN ou biometria | Não é necessariamente senha da conta Windows. |
| Windows/Chrome | Provedor configurado, incluindo Google Password Manager | Não prometer Windows Hello em todas as configurações. |

A Apple documenta uso de Face ID/Touch ID e sincronização no iCloud Keychain. O servidor conhece a chave pública, não a chave privada. *(Fonte: Apple — segurança de passkeys)*

Google documenta Chrome/Android a partir do Android 9, provedores adicionais no Android 14 e suporte entre dispositivos. No Chrome/Windows, o gerenciador escolhido influencia a jornada. *(Fonte: Google — ambientes suportados)*

A Microsoft documenta Windows Hello com PIN ou biometria; a interface moderna de gestão depende da versão/atualização do Windows. Suporte de protocolo e tela de gerenciamento não são a mesma coisa. *(Fonte: Microsoft — passkeys)*

**Política recomendada:** aceitar sincronização. A mesma credencial pode ser utilizável em outro aparelho, e autenticação pelo celular em um computador pode envolver QR e proximidade. Isso não exige chave USB. Não usar IP, fingerprint, AAGUID ou nome amigável como identificação física. *(Fonte: FIDO Alliance — passkeys)*

Na interface, detectar WebAuthn/contexto seguro. Para cadastrar localmente, verificar disponibilidade de autenticador de plataforma. Para login, não esconder toda opção só porque não há autenticador local: outra forma suportada de acessar uma credencial pode existir. Detecção de capacidade não revela se uma conta já tem passkey naquele aparelho. *(Fonte: SimpleWebAuthn — browser)*

Configuração proposta: hostname estável e restrito ao painel como RP ID; origin exato da página onde a cerimônia ocorre. Exemplo fictício: RP ID `painel.exemplo.com`, origin `https://painel.exemplo.com`. Se API e frontend tiverem hosts diferentes, não usar automaticamente o hostname interno da API como origin esperado. Configurar explicitamente, sem confiar em headers arbitrários de proxy.

Não incluir domínios personalizados de checkout nem wildcard irrestrito. Produção usa HTTPS. `localhost` funciona no próprio dispositivo em desenvolvimento; para testar no iPhone o projeto do PC, usar HTTPS de teste e RP ID próprio. **HTTP por IP de LAN não é equivalente a `localhost`** — achado real confirmado na tentativa anterior (seção 5.3B de `docs/plan.md`): WebAuthn recusa endereço IP como RP ID com erro "invalid domain".

Mudança de domínio pode exigir recadastro/migração planejada; não presumir que todas as credenciais existentes funcionarão no domínio novo. Separar credenciais de teste e produção.

## 9. Interface, erros e recuperação

Botão "Entrar com passkey" independente dos campos de e-mail/senha. Somente clique inicia a operação; autofill condicional fica fora da primeira versão. Não disparar em efeito React, remount ou refetch.

Estados: pronto → aguardando dispositivo → validando → carregando sessão → autenticado/erro. Uma tentativa ativa por interface. Permitir cancelar e voltar ao login por senha. Evitar retries automáticos da cerimônia e abortar/descartar callbacks ao desmontar ou trocar contexto.

Configurações: lista com nomes amigáveis e datas disponíveis, cadastro, renomeação e remoção. Skeleton só quando não houver dados iniciais; preservar conteúdo durante atualização. Nome do aparelho é descrição, não prova de identidade.

| Situação | Resposta da interface |
| --- | --- |
| Cancelamento/NotAllowedError | "Não foi possível concluir. Tente novamente ou entre com sua senha." Não afirmar que a biometria estava errada. |
| Credencial desconhecida/excluída | Falha genérica e alternativa de senha/recuperação. |
| Expiração | Nova tentativa explícita com challenge novo. |
| Conta indisponível | Mensagem conforme política existente, sem detalhes sensíveis. |
| Rede falha após confirmação | Consultar sessão uma vez antes de iniciar nova cerimônia; não marcar sucesso localmente. |
| Limite de tentativas | Exibir espera e respeitar resposta do servidor. |

Após sucesso, reaproveitar finalização de login existente no Refine/authProvider (`apps/panel/src/lib/auth-provider.ts`). Recarregar a sessão autoritativa e os dados do usuário. Antes de carregar outra conta, limpar caches privados da conta anterior; usar chaves de consulta com contexto correto. Não criar outro `QueryClient`.

Validar redirecionamentos com destinos locais autorizados. Selecionar loja e carregar permissões pelo fluxo atual. Uma resposta de sucesso do frontend sem sessão aceita pela API não libera o painel.

Recuperação: oferecer senha com TOTP quando aplicável ou recuperação existente. Cadastro de passkey não apaga a senha, não desliga TOTP e não torna e-mail simples um bypass. Recuperação completa deve permitir revisar credenciais e sessões comprometidas.

Excluir na Titans impede novos logins daquela credencial, mas não garante apagamento no provedor. Apagar no gerenciador pode deixar o registro listado na Titans. Revogação de credencial não encerra automaticamente sessões já abertas: para incidente, oferecer também revogação de sessões pelo mecanismo existente. Na primeira versão, registrar auditoria e notificar cadastro/exclusão; **não registrar assertions completas, challenges ou dados biométricos.**

## 10. Plano incremental para execução

| Tarefa | Dependências | Entrega e critério de aceite |
| --- | --- | --- |
| PK-LOGIN-01 — inventário | Nenhuma | Versões e fonte instalada; auth client, sessão, schema, hooks, admin e rotas reais. Evidência de onde UV é exigido. |
| PK-LOGIN-02 — política/configuração | 01 | RP ID/origins, credenciais descobríveis, UV, método principal sem TOTP adicional. Conflitos de roles documentados e tratados sem bypass. |
| PK-LOGIN-03 — persistência/plugin | 02 | Migration incremental e plugins compatíveis nos objetos existentes. Cadastro/login funcionam em ambiente de teste sem alterar usuários/sessões anteriores. |
| PK-LOGIN-04 — gerenciamento seguro | 03 | Reconfirmação e CRUD de credenciais. Sessão roubada isolada não cadastra; chamadas diretas também protegidas. |
| PK-LOGIN-05 — login sem e-mail | 03 | Fluxo oficial cria sessão somente após prova válida; UV ausente falha; senha/TOTP preservados. |
| PK-LOGIN-06 — interface/contexto | 04–05 | Botão, seção segurança, erros, sessão e escolha de loja. Sem duplo prompt, cache de outro usuário ou redirecionamento aberto. |
| PK-LOGIN-07 — recuperação/auditoria | 04–06 | Remoção da última credencial, alternativa de senha, revogação e notificações. Recuperação não remove TOTP silenciosamente. |
| PK-LOGIN-08 — validação/liberação | 01–07 | Testes automatizados e aparelhos reais; rollout por flag. Rollback mantém login por senha funcionando e preserva dados. |

Se UV obrigatório não puder ser demonstrado no plugin instalado, PK-LOGIN-02 deve registrar a adaptação mínima suportada antes de continuar. Não finalizar como "seguro por pedir Face ID".

### Status real de execução (atualizado durante a implementação, não pesquisa)

| Tarefa | Status | Evidência |
| --- | --- | --- |
| PK-LOGIN-01 — inventário | **Concluído** | `better-auth@1.7.5`, `@better-auth/passkey@1.7.5`, `@simplewebauthn/server@13.3.3` confirmados lendo `node_modules` direto. Achado: `requireUserVerification: false` fixo no código do plugin instalado (registro E autenticação) — não configurável pelas opções públicas. `freshSessionMiddleware` (usado por padrão no cadastro) só olha `session.createdAt`, não reconfirma senha/TOTP. |
| PK-LOGIN-02 — política/configuração | **Concluído** | `apps/api/src/auth/auth-config.ts`: `authenticatorSelection: { residentKey: "required", userVerification: "required" }`. UV real forçada via `registration.afterVerification`/`authentication.afterVerification` (pontos de extensão oficiais do plugin, que recebem o `verification` completo do `@simplewebauthn/server` — `userVerified` sempre presente ali independente da flag hardcoded) — rejeita com erro se `userVerified` for `false`. Não foi necessário trocar de biblioteca nem escrever verificação própria. |
| PK-LOGIN-03 — persistência/plugin | **Concluído** (schema já existia) | Tabela `passkey` (`packages/db/src/schema/auth.ts`) já cobria os campos que a versão instalada do plugin usa — nenhuma migration nova precisou ser gerada. |
| PK-LOGIN-04 — gerenciamento seguro | **Concluído** | Novo `POST /api/security/elevate` (`apps/api/src/identity/security.controller.ts`) — exige senha ou TOTP conforme `user.twoFactorEnabled` (decidido pelo servidor, não pelo cliente); usa `auth.api.verifyPassword` (API server-only do Better Auth, sem criar sessão nova) ou `auth.api.verifyTOTP`. Seta o mesmo cookie `mfa_elevated` já usado por `/api/platform/elevate` — "recentemente reautenticado" é um conceito só. `apps/api/src/auth/register-auth-routes.ts` recusa `generate-register-options`/`verify-registration`/`delete-passkey` sem esse cookie (`verify-passkey-elevation.ts`), no mesmo padrão já usado pelo Turnstile. Testado de ponta a ponta no navegador: senha errada → rejeitado com mensagem clara; senha certa → `201` no elevate e só então o `generate-register-options` é liberado (confirmado pelos logs de rede, não suposição). |
| PK-LOGIN-05 — login sem e-mail | **Concluído e confirmado com dispositivo real** | Botão "Entrar com Passkey" em `LoginPage.tsx`, chama `authClient.signIn.passkey()` direto — sem pedir e-mail antes, sem passo de TOTP depois (a própria passkey com UV obrigatória já é o segundo fator). Usuário testou cadastro + login de ponta a ponta no próprio Windows (Windows Hello, PIN) com sucesso. **Ainda não testado em iPhone/Android** — usuário confirmou que vai testar depois. |
| PK-LOGIN-06 — interface/contexto | **Concluído** | Seção "Chaves de acesso" em `SettingsPage.tsx`: listar, adicionar (com reconfirmação) e remover (com reconfirmação, mostrando o nome da chave que vai ser removida). `better-auth`/`@better-auth/passkey/client`/zod isolados em `apps/panel/src/lib/auth-client.ts`, sempre `import()` dinâmico (chunk à parte, ~42KB gzip 14KB, confirmado no `pnpm build`) pra não pesar no carregamento normal do login. Botão com a mesma animação do "Entrar" (spinner/certo/x), cor/borda "ghost" que já tinha antes; erro de login sempre genérico (`GENERIC_PASSKEY_LOGIN_ERROR`) por segurança — não diferencia motivo pra não dar pista de enumeração de conta. |
| PK-LOGIN-07 — recuperação/auditoria | **Parcial** | Aviso implementado: `SettingsPage.tsx` mostra "Esta é sua última chave de acesso..." antes de confirmar a remoção quando `passkeysQuery.data?.length === 1` — não bloqueia (a senha sempre existe como método base, não é "ficar trancado de fora"), só avisa. `typecheck`/`biome` limpos; verificação end-to-end no navegador não foi possível nesta rodada por faltar uma passkey real cadastrada na conta de teste (cadastro exige Windows Hello/biometria, não automatizável). Ainda falta: revogação de sessões associada a incidente de credencial; notificação de cadastro/exclusão (nenhuma tabela de auditoria existe no schema — `grep` por `audit_events` não encontrou nada, seria trabalho novo, não só a UI). |
| PK-LOGIN-08 — validação/liberação | **Parcial** | Testes automatizados (seção 11) não foram escritos. Dispositivo real: Windows confirmado pelo usuário (cadastro + login); iPhone/Android pendentes (usuário vai testar). Rollout por flag não existe (a feature já está direto no ar pra quem acessa `/login`, sem flag). |

**Fora do escopo original de PK-LOGIN, mas construído na mesma leva por pedido do usuário (UI do login como um todo):**
- Passo de TOTP (login por senha) redesenhado: banner some, tela centralizada, código em 6 caixinhas com auto-avanço/colar/auto-envio ao completar, botão "Confirmar" com a mesma animação do "Entrar", "Usar código de backup" (80%) + "Voltar" (20%, vermelho) lado a lado.
- Borda adicionada nos botões "Entrar"/"Criar conta" (só na tela de login).

**Divergência da política original, decidida durante a implementação:** a seção 5 original sugeria reaproveitar `mfa-elevation.ts` "se houver". Foi reaproveitado o cookie/conceito (`mfa_elevated`, `isMfaElevated`), mas com um endpoint novo (`/api/security/elevate`) em vez do `/api/platform/elevate` existente, porque este último exige TOTP incondicionalmente (correto pra papéis de plataforma, que são obrigados a ter 2FA) — contas comuns podem nunca ter ativado TOTP, e precisavam do caminho por senha.

## 11. Testes obrigatórios

### Automatizados e integração

- Cadastro com sessão completa e prova recente; rejeitar sessão pendente de TOTP e sessão isolada sem reconfirmação.
- Credencial descobrível autentica sem e-mail. Várias contas selecionam o usuário correspondente; credential ID/user handle inconsistentes falham.
- Conta bloqueada, desativada ou excluída não obtém sessão utilizável; mesmas políticas comuns de onboarding/verificação permanecem.
- Challenge expirado, reutilizado, de outra tentativa ou finalidade: rejeitar, inclusive sob concorrência.
- Signature/origin/RP ID incorretos e UV ausente: rejeitar no servidor.
- Criação e verificação via endpoints diretos não contornam restrições.
- Exclusão/revogação impede login futuro; corrida revogação/login tem comportamento definido. Sessões existentes seguem política explícita.
- Login por senha continua pedindo TOTP quando devido; passkey válida conclui sem etapa de TOTP; flag `twoFactorEnabled` permanece intacta.
- Sessão, expiração, logout e revogação funcionam nas APIs, não apenas na UI.
- Acesso a outra loja/role indevida falha após login legítimo.
- CSRF/login CSRF, redirecionamento externo, payload excessivo e abuso de emissão/verificação têm tratamento.
- Remount/StrictMode, clique duplo, duas abas, timeout e falha de rede não produzem associação de conta errada.
- Contadores e credenciais sincronizadas seguem a validação da biblioteca; não impor incremento universal inventado.

### Dispositivos reais

Safari/iPhone com Face ID ou Touch ID e alternativa de código; Chrome/Android com biometria/PIN; Edge/Windows Hello com PIN e biometria quando disponível; Chrome/Windows com provedor configurado. Registrar versões exatas e provedor de cada teste.

Cobrir cadastro, logout, entrada sem e-mail, múltiplas contas, cancelamento, tela bloqueada, credencial sincronizada em outro aparelho, credencial removida, perda de conexão e aparelho sem suporte. Autenticador virtual valida protocolo, mas não substitui evidência da UX nativa.

## 12. Pendências e bloco final para a IA programadora

Pendências reais: versões e runtime; propagação de UV no plugin; rotas e semântica dos challenges; reconfirmação existente; bloqueios comuns de conta; políticas especiais de administrador; configuração de sessão/cache; domínio definitivo; APIs de recuperação; testes de aparelhos. Nenhum desses itens foi certificado nesta pesquisa.

**Delta a incorporar:** substituir as tarefas antigas de passkeys por PK-LOGIN-01...08. Implementar cadastro nas configurações e botão de login sem e-mail usando o Better Auth existente. Passkey é autenticação principal com UV obrigatório, sem TOTP adicional nessa jornada. Preservar senha + TOTP e todas as permissões atuais.

Usar credenciais descobríveis, autenticação oficial, cadastro pelo autenticador da plataforma e sessão padrão. Proteger gerenciamento com reconfirmação, inclusive nas rotas diretas. Não criar auth paralela, não exigir USB e não prometer identidade física do aparelho. Aplicar apenas mudanças incrementais de plugin, schema, políticas, interface e testes; remover deste complemento qualquer implementação financeira ou bloqueio geral ao login por passkey.

Se uma política administrativa existente conflitar, manter o bloqueio específico desse método para a role afetada e registrar a decisão pendente; não eliminar sua proteção silenciosamente. Liberar a funcionalidade somente após os critérios de UV, sessão, isolamento e regressão serem demonstrados.
