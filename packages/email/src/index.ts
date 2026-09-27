import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';

/**
 * Templates de e-mail transacional. HTML escrito à mão de propósito (sem
 * `@react-email`/MJML — avaliado na pesquisa MAIL de 26/09/2026 e descartado:
 * sem lacuna real que justifique a dependência). Agora com 4 templates
 * dividindo o mesmo layout (`buildEmailHtml`), a partir dos protótipos
 * aprovados pelo usuário. Consumido apenas por apps/worker — nunca importado
 * em um bundle de navegador.
 */

interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/**
 * Texto puro, assunto neutro, só o link — a ÚNICA versão comprovadamente
 * entregue até agora (pesquisa confirmou: domínio com dias de vida e zero
 * histórico faz o Gmail avaliar cada envio "a frio", com escrutínio extra
 * pra linguagem tipo "código de verificação"/"confirme sua conta" perto de
 * um link — clássico padrão de phishing de account-takeover pra quem não
 * tem reputação nenhuma ainda). É esta que `auth-config.ts` usa hoje —
 * ver `renderVerificationEmailHtml` abaixo pro template com a marca.
 */
function renderVerificationEmail(payload: { url: string }): RenderedEmail {
  const { url } = payload;
  return {
    subject: 'TitansHub',
    text: url,
    html: '',
  };
}

// ---------------------------------------------------------------------------
// Sistema visual compartilhado dos 4 templates com marca (protótipos
// aprovados em 26/09/2026: confirmação de e-mail, recuperação de senha,
// senha alterada, novo acesso). NÃO é o que `auth-config.ts` usa por padrão
// hoje (ver comentário acima) — fica pronto pra entrar quando MAIL-01 (fix do
// consumo do link por scanner) e MAIL-03/04/05 (backend dos outros 3 fluxos)
// estiverem prontos, e depois de uma rodada de reputação/QA de cliente real
// (MAIL-07) — não antes, senão repete o descarte silencioso já diagnosticado.
// ---------------------------------------------------------------------------

const ASSET_BASE = 'https://titanshub.com.br';

const COLOR = {
  pageBg: '#eef2fa',
  cardBg: '#ffffff',
  header: '#4527e8',
  accent: '#4527e8',
  heading: '#0b1020',
  body: '#4c4e79',
  muted: '#8688ab',
  boxBg: '#f4f3ff',
  boxBorder: '#e7e6fb',
  divider: '#eceefb',
  footerText: '#8688ab',
};

const FONT_STACK =
  "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

type IconName = 'shield-check' | 'shield-alert' | 'mail-check' | 'lock-key';

/**
 * Achado real (26/09/2026): o Gmail faz cache de imagem por URL — como
 * reusamos a mesma URL do icone mail-check em varias correcoes hoje, o
 * Gmail continuou servindo a primeira versao (com o corte) do cache dele,
 * mesmo com o arquivo certo ja publicado no servidor. `?v=` na query
 * força um fetch novo sempre que o arquivo muda de verdade.
 */
const ICON_CACHE_BUST: Partial<Record<IconName, string>> = {
  'mail-check': '2',
};

function iconUrl(name: IconName): string {
  const v = ICON_CACHE_BUST[name];
  return `${ASSET_BASE}/email/icon-${name}.png${v ? `?v=${v}` : ''}`;
}

/**
 * Experimento com SVG cru (26/09/2026) revertido: testado ao vivo, o icone
 * ficou em branco num dos clientes (Gmail nem sempre renderiza `<svg>` em
 * e-mail) — pior que uma cor fixa que nunca muda, que e o que a imagem
 * (PNG) garante. Volta a ser so imagem pros 4 icones.
 */
function eyebrowIconMarkup(icon: IconName): string {
  return `<img class="tt-eyebrow-icon" src="${iconUrl(icon)}" width="60" height="60" alt="" style="display:block;" />`;
}

/**
 * Botão "à prova de bala": tabela largura 100% + bgcolor real (não só CSS)
 * + fallback VML pro Outlook. Voltou a ser CSS puro (não imagem) a pedido
 * do usuário — full width não dá pra fazer com imagem de pixel fixo, e o
 * ganho de robustez em dark mode do Gmail não compensou perder isso.
 */
function buttonHtml(url: string, label: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 4px;">
  <tr>
    <td class="tt-btn-pulse" style="border-radius:8px;background:${COLOR.accent};" bgcolor="${COLOR.accent}">
      <!--[if mso]>
      <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${url}" style="height:52px;v-text-anchor:middle;width:100%;" arcsize="15%" stroke="f" fillcolor="${COLOR.accent}">
      <w:anchorlock/>
      <center style="color:#ffffff;font-family:${FONT_STACK};font-size:16px;font-weight:700;">${label} &#8594;</center>
      </v:roundrect>
      <![endif]-->
      <!--[if !mso]><!-->
      <a href="${url}" target="_blank" style="display:block;width:100%;box-sizing:border-box;padding:16px 28px;font-family:${FONT_STACK};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;text-align:center;">${label} &#8594;</a>
      <!--<![endif]-->
    </td>
  </tr>
</table>`;
}

/** "Você também pode acessar..." / "Se o botão não funcionar..." + caixa lilás com o link cru. */
function fallbackUrlBox(introText: string, url: string): string {
  return `<p style="margin:4px 0 10px;font-size:15px;color:${COLOR.body};">${introText}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.boxBg};border-radius:8px;margin:0 0 20px;">
  <tr><td style="padding:14px 16px;word-break:break-all;">
    <a href="${url}" style="color:${COLOR.accent};font-size:14px;text-decoration:underline;">${url}</a>
  </td></tr>
</table>`;
}

/** Caixa "Detalhes do acesso" (só o template novo-acesso). */
function detailsBox(rows: Array<{ label: string; value: string }>): string {
  const rowsHtml = rows
    .map((row, i) => {
      const border = i === rows.length - 1 ? '' : `border-bottom:1px solid ${COLOR.divider};`;
      return `<tr>
        <td style="padding:14px 0;${border}color:${COLOR.muted};font-size:14px;">${row.label}</td>
        <td style="padding:14px 0;${border}color:${COLOR.heading};font-size:15px;font-weight:700;text-align:right;">${row.value}</td>
      </tr>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${COLOR.boxBorder};border-radius:12px;margin:22px 0;">
  <tr><td style="background:${COLOR.boxBg};padding:14px 20px;font-weight:700;color:${COLOR.heading};font-size:15px;border-radius:12px 12px 0 0;">Detalhes do acesso</td></tr>
  <tr><td style="padding:0 20px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rowsHtml}</table>
  </td></tr>
</table>`;
}

/** Caixa "Precisa de ajuda? Fale com o suporte" — igual nos 4 templates. */
function helpBox(): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.boxBg};border-radius:12px;margin:28px 0 0;">
  <tr>
    <td width="56" style="padding:20px 0 20px 20px;vertical-align:top;">
      <img src="${ASSET_BASE}/email/icon-chat.png" width="28" height="28" alt="" style="display:block;" />
    </td>
    <td style="padding:20px 20px 20px 12px;">
      <p style="margin:0 0 4px;font-weight:700;color:${COLOR.heading};font-size:15px;">Precisa de ajuda?</p>
      <a href="${ASSET_BASE}/" style="color:${COLOR.accent};font-size:14px;text-decoration:underline;">Fale com o suporte</a>
    </td>
  </tr>
</table>`;
}

interface EmailShellOptions {
  eyebrowIcon: IconName;
  eyebrowLabel: string;
  heading: string;
  /** HTML entre o título e o botão: saudação, parágrafos, caixa de detalhes etc. */
  introHtml: string;
  buttonLabel: string;
  buttonUrl: string;
  /** HTML depois do botão: caixa de link cru + avisos, na ordem que cada template pede. */
  afterButtonHtml: string;
  /** "Até já," + "Equipe Titans Hub", ou só "Equipe Titans Hub" — varia por template. */
  signoffHtml: string;
  footerReason: string;
  footerExtraLine?: string;
}

function buildEmailHtml(opts: EmailShellOptions): string {
  const footerExtra = opts.footerExtraLine
    ? `<p style="margin:6px 0 0;">${opts.footerExtraLine}</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="x-apple-disable-message-reformatting">
<!--[if !mso]><!--><meta http-equiv="X-UA-Compatible" content="IE=edge"><!--<![endif]-->
<!--
  color-scheme: light-only (não "light dark") de propósito: a pesquisa MAIL
  de 26/09/2026 confirmou que exatamente o padrão deste template (header
  navy sólido + texto claro) é o cenário historicamente mais quebrado em
  dark mode (Gmail/Outlook reescrevendo cores por seletor). Forçar claro
  evita esse risco em vez de arriscar um header ilegível sem ter testado
  ainda em cliente real (MAIL-07 cobre esse teste).
-->
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<!--[if mso]>
<xml><o:OfficeDocumentSettings><o:AllowPNG/><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml>
<![endif]-->
<!--[if !mso]><!-->
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700;800&display=swap" rel="stylesheet">
<!--<![endif]-->
<style type="text/css">
  body,table,td { -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
  table,td { mso-table-lspace:0pt; mso-table-rspace:0pt; border-collapse:collapse; }
  img { border:0; line-height:100%; outline:none; text-decoration:none; }
  body { margin:0; padding:0; width:100% !important; background:${COLOR.pageBg}; }
  @media only screen and (max-width:620px) {
    .tt-container { width:100% !important; }
    .tt-body-pad { padding:28px 24px !important; }
    .tt-eyebrow-td { width:44px !important; }
    .tt-eyebrow-icon { width:34px !important; height:34px !important; }
    .tt-h1 { font-size:22px !important; line-height:1.3 !important; }
  }
  /*
    Animacao so roda em clientes que suportam @keyframes (Gmail web, Apple
    Mail, a maioria dos webmails modernos). Onde nao suporta (Outlook,
    principalmente), o botao so fica parado, normal - nunca quebra nem
    afeta o link em si. Sutil de proposito: so a sombra "respirando", sem
    mudar tamanho/posicao do botao.
  */
  @keyframes tt-pulse {
    0%, 100% { box-shadow: 0 0 0 0 rgba(69,39,232,0.45); }
    50% { box-shadow: 0 0 0 9px rgba(69,39,232,0); }
  }
  .tt-btn-pulse { animation: tt-pulse 2.2s ease-in-out infinite; }
</style>
</head>
<body style="margin:0;padding:0;background:${COLOR.pageBg};">
<!--[if mso]>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.pageBg};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" class="tt-container" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:${COLOR.cardBg};border-radius:16px;overflow:hidden;">
  <tr><td align="center" style="background:${COLOR.header};padding:22px 24px 18px;" bgcolor="${COLOR.header}">
    <img src="${ASSET_BASE}/email/header-logo-subtitle.png?v=3" width="380" alt="Titans Hub — A sua gateway de pagamentos" style="display:block;margin:0 auto;width:380px;max-width:80%;height:auto;" />
  </td></tr>
  <tr><td style="background:#2c1899;height:3px;line-height:3px;font-size:0;" bgcolor="#2c1899">&nbsp;</td></tr>
  <tr><td class="tt-body-pad" style="padding:36px 40px 32px;font-family:${FONT_STACK};">

    <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>
      <td class="tt-eyebrow-td" width="72" valign="top" style="padding-top:2px;">${eyebrowIconMarkup(opts.eyebrowIcon)}</td>
      <td valign="top">
        <span style="display:inline-block;background:#ece7fc;color:${COLOR.accent};font-weight:700;font-size:12px;letter-spacing:.06em;text-transform:uppercase;font-family:${FONT_STACK};padding:4px 10px;border-radius:20px;">${opts.eyebrowLabel}</span>
        <h1 class="tt-h1" style="margin:6px 0 20px;font-size:30px;line-height:1.25;font-weight:800;color:${COLOR.heading};font-family:${FONT_STACK};">${opts.heading}</h1>
      </td>
    </tr></table>

    ${opts.introHtml}

    ${buttonHtml(opts.buttonUrl, opts.buttonLabel)}

    ${opts.afterButtonHtml}

    ${opts.signoffHtml}

    ${helpBox()}

  </td></tr>
</table>
<table role="presentation" class="tt-container" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;">
  <tr><td align="center" style="padding:20px 24px 0;font-family:${FONT_STACK};font-size:13px;line-height:1.6;color:${COLOR.footerText};">
    <p style="margin:0;">${opts.footerReason}</p>
    <p style="margin:6px 0 0;">
      <a href="${ASSET_BASE}/" style="color:${COLOR.accent};text-decoration:underline;">Privacidade</a>
      &nbsp;|&nbsp;
      <a href="${ASSET_BASE}/" style="color:${COLOR.accent};text-decoration:underline;">Central de ajuda</a>
    </p>
    <p style="margin:6px 0 0;">© 2026 Titans Hub. Todos os direitos reservados.</p>
    ${footerExtra}
  </td></tr>
</table>
</td></tr>
</table>
<!--[if mso]>
</td></tr></table>
<![endif]-->
</body>
</html>`;
}

function greetingParagraph(userName: string | undefined): string {
  const name = userName?.trim();
  return `<p style="margin:0 0 18px;font-size:19px;font-weight:700;color:${COLOR.heading};font-family:${FONT_STACK};">Olá${name ? `, ${name}` : ''}!</p>`;
}

function p(text: string, color = COLOR.body): string {
  return `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:${color};font-family:${FONT_STACK};">${text}</p>`;
}

// ---------------------------------------------------------------------------
// 1) Confirmação de cadastro (verifica e-mail) — versão com marca. Payload
// segue o mesmo formato de `renderVerificationEmail`; `expiresInLabel` NÃO
// tem default fixo em "24 horas" de propósito — a pesquisa MAIL encontrou
// que o default real do Better Auth pra `emailVerification.expiresIn` é
// 3600s (1h); quem chamar isso tem que passar o valor de verdade configurado
// em auth-config.ts, não o texto do protótipo.
// ---------------------------------------------------------------------------
interface VerificationHtmlPayload {
  url: string;
  userName?: string;
  expiresInLabel?: string;
}

function renderVerificationEmailHtml(payload: VerificationHtmlPayload): RenderedEmail {
  const { url, userName, expiresInLabel = '1 hora' } = payload;
  const html = buildEmailHtml({
    eyebrowIcon: 'mail-check',
    eyebrowLabel: 'VERIFICAÇÃO DE E-MAIL',
    heading: 'Confirme seu e-mail',
    introHtml: `${greetingParagraph(userName)}${p('Confirme seu endereço de e-mail para continuar seu cadastro na Titans Hub.')}`,
    buttonLabel: 'Confirmar meu e-mail',
    buttonUrl: url,
    afterButtonHtml: `
      <p style="margin:4px 0 4px;font-size:14px;color:${COLOR.muted};font-family:${FONT_STACK};text-align:center;">Este link é válido por ${expiresInLabel}.</p>
      <p style="margin:0 0 20px;font-size:14px;color:${COLOR.muted};font-family:${FONT_STACK};text-align:center;">Não iniciou este cadastro? Você pode ignorar este e-mail.</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid ${COLOR.divider};font-size:0;line-height:0;padding:0 0 20px;">&nbsp;</td></tr></table>
      ${fallbackUrlBox('Se o botão não funcionar, copie e cole este link no navegador:', url)}
    `,
    signoffHtml: `<p style="margin:0;font-size:16px;color:${COLOR.body};font-family:${FONT_STACK};">Até já,<br/><strong style="color:${COLOR.heading};">Equipe Titans Hub</strong></p>`,
    footerReason: 'Você recebeu este e-mail porque iniciou um cadastro na Titans Hub.',
  });
  return {
    subject: 'Confirme seu e-mail — Titans Hub',
    text: `Confirme seu e-mail para continuar seu cadastro na Titans Hub:\n\n${url}\n\nEste link é válido por ${expiresInLabel}. Não iniciou este cadastro? Você pode ignorar este e-mail.`,
    html,
  };
}

// ---------------------------------------------------------------------------
// 2) Recuperação de senha (MAIL-03, ligado de verdade em auth-config.ts:
// `sendResetPassword` chama `enqueueEmail` com este template).
// `expiresInLabel` não é fixo em código — vem do payload já formatado pra
// bater com `resetPasswordTokenExpiresIn` de auth-config.ts (30 minutos).
// ---------------------------------------------------------------------------
interface PasswordResetPayload {
  url: string;
  userName?: string;
  expiresInLabel?: string;
}

function renderPasswordResetEmail(payload: PasswordResetPayload): RenderedEmail {
  const { url, userName, expiresInLabel = '1 hora' } = payload;
  const html = buildEmailHtml({
    eyebrowIcon: 'lock-key',
    eyebrowLabel: 'RECUPERAÇÃO DE ACESSO',
    heading: 'Redefina sua senha',
    introHtml: `${greetingParagraph(userName)}${p('Recebemos uma solicitação para redefinir sua senha. Clique abaixo para criar uma nova senha para sua conta Titans Hub.')}`,
    buttonLabel: 'Redefinir minha senha',
    buttonUrl: url,
    afterButtonHtml: `
      <p style="margin:2px 0 22px;font-size:14px;color:${COLOR.muted};font-family:${FONT_STACK};text-align:center;">Válido por ${expiresInLabel} • Uso único</p>
      ${p('Não solicitou esta alteração? Ignore este e-mail.<br/>Sua senha permanecerá a mesma.')}
      ${p('Não compartilhe este link.', COLOR.muted)}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid ${COLOR.divider};font-size:0;line-height:0;padding:0 0 20px;">&nbsp;</td></tr></table>
      ${fallbackUrlBox('Se o botão não funcionar, copie e cole este link no navegador:', url)}
    `,
    signoffHtml: `<p style="margin:0;font-size:16px;color:${COLOR.body};font-family:${FONT_STACK};">Até já,<br/><strong style="color:${COLOR.heading};">Equipe Titans Hub</strong></p>`,
    footerReason: 'Você recebeu este e-mail porque foi solicitada a recuperação da sua conta.',
  });
  return {
    subject: 'Redefina sua senha — Titans Hub',
    text: `Recebemos uma solicitação para redefinir sua senha da Titans Hub:\n\n${url}\n\nVálido por ${expiresInLabel} • uso único. Não solicitou esta alteração? Ignore este e-mail — sua senha permanecerá a mesma. Não compartilhe este link.`,
    html,
  };
}

// ---------------------------------------------------------------------------
// 3) Senha alterada (MAIL-04) — dois gatilhos possíveis (onPasswordReset
// nativo do Better Auth, ou changePassword autenticado, que precisa de
// lógica própria — ver pesquisa MAIL). `recoverUrl` é o link de "não fui
// eu" (recuperação de acesso), não um link de sessão.
// ---------------------------------------------------------------------------
interface PasswordChangedPayload {
  userName?: string;
  recoverUrl: string;
}

function renderPasswordChangedEmail(payload: PasswordChangedPayload): RenderedEmail {
  const { userName, recoverUrl } = payload;
  const html = buildEmailHtml({
    eyebrowIcon: 'shield-check',
    eyebrowLabel: 'SEGURANÇA DA CONTA',
    heading: 'Sua senha foi atualizada',
    introHtml: `${greetingParagraph(userName)}${p('A senha da sua conta Titans Hub foi alterada com sucesso.')}${p('Se foi você, nenhuma ação é necessária. Use sua nova senha no próximo acesso.')}<p style="margin:0 0 8px;font-size:17px;font-weight:700;color:${COLOR.heading};font-family:${FONT_STACK};">Não foi você?</p>${p('Recupere o acesso à sua conta e entre em contato com nosso suporte.')}`,
    buttonLabel: 'Proteger minha conta',
    buttonUrl: recoverUrl,
    afterButtonHtml: `
      ${fallbackUrlBox('Você também pode acessar pelo navegador:', recoverUrl)}
      ${p('Não compartilhe sua senha ou códigos de verificação.')}
    `,
    signoffHtml: `<p style="margin:0 0 4px;font-size:16px;font-weight:700;color:${COLOR.heading};font-family:${FONT_STACK};">Equipe Titans Hub</p>`,
    footerReason: 'Você recebeu este aviso porque sua senha foi alterada.',
    footerExtraLine: 'Mensagem automática.',
  });
  return {
    subject: 'Sua senha foi atualizada — Titans Hub',
    text: `A senha da sua conta Titans Hub foi alterada com sucesso. Se foi você, nenhuma ação é necessária.\n\nNão foi você? Recupere o acesso: ${recoverUrl}\n\nNão compartilhe sua senha ou códigos de verificação.`,
    html,
  };
}

// ---------------------------------------------------------------------------
// 4) Novo acesso detectado (MAIL-05) — linguagem deliberadamente qualitativa
// (sem afirmar identificação de hardware físico, ver pesquisa MAIL seção 4).
// Todos os campos chegam PRONTOS (já formatados/mascarados) — mascaramento
// de IP e política de retenção são decisão da aplicação, não do template.
// ---------------------------------------------------------------------------
interface NewAccessPayload {
  userName?: string;
  occurredAtLabel: string;
  device: string;
  location: string;
  maskedIp: string;
  reviewUrl: string;
}

function renderNewAccessEmail(payload: NewAccessPayload): RenderedEmail {
  const { userName, occurredAtLabel, device, location, maskedIp, reviewUrl } = payload;
  const html = buildEmailHtml({
    eyebrowIcon: 'shield-alert',
    eyebrowLabel: 'SEGURANÇA DA CONTA',
    heading: 'Novo acesso detectado',
    introHtml: `${greetingParagraph(userName)}${p('Sua conta Titans Hub foi acessada em um dispositivo que ainda não reconhecemos.')}${detailsBox(
      [
        { label: 'Data e horário', value: occurredAtLabel },
        { label: 'Dispositivo', value: device },
        { label: 'Localização aproximada', value: location },
        { label: 'Endereço IP', value: maskedIp },
      ],
    )}${p('Se foi você, nenhuma ação é necessária.')}<p style="margin:0 0 8px;font-size:17px;font-weight:700;color:${COLOR.heading};font-family:${FONT_STACK};">Não reconhece este acesso?</p>${p('Altere sua senha e encerre as sessões desconhecidas.')}`,
    buttonLabel: 'Revisar atividade',
    buttonUrl: reviewUrl,
    afterButtonHtml: fallbackUrlBox('Você também pode acessar pelo navegador:', reviewUrl),
    signoffHtml: `<p style="margin:0;font-size:16px;color:${COLOR.body};font-family:${FONT_STACK};">Até já,<br/><strong style="color:${COLOR.heading};">Equipe Titans Hub</strong></p>`,
    footerReason: 'Você recebeu este alerta para acompanhar a segurança da sua conta.',
    footerExtraLine: 'Mensagem automática.',
  });
  return {
    subject: 'Novo acesso detectado — Titans Hub',
    text: `Sua conta Titans Hub foi acessada em um dispositivo que ainda não reconhecemos.\n\nData e horário: ${occurredAtLabel}\nDispositivo: ${device}\nLocalização aproximada: ${location}\nEndereço IP: ${maskedIp}\n\nSe foi você, nenhuma ação é necessária. Não reconhece este acesso? Revise: ${reviewUrl}`,
    html,
  };
}

const templates: Record<string, (payload: never) => RenderedEmail> = {
  verification: renderVerificationEmail as (payload: never) => RenderedEmail,
  'verification-html': renderVerificationEmailHtml as (payload: never) => RenderedEmail,
  'password-reset': renderPasswordResetEmail as (payload: never) => RenderedEmail,
  'password-changed': renderPasswordChangedEmail as (payload: never) => RenderedEmail,
  'new-access': renderNewAccessEmail as (payload: never) => RenderedEmail,
};

let sesClient: SESv2Client | undefined;
function getSesClient(): SESv2Client {
  sesClient ??= new SESv2Client({ region: process.env.SES_REGION ?? 'sa-east-1' });
  return sesClient;
}

export interface EmailOutboxRow {
  toEmail: string;
  template: string;
  payload: unknown;
}

/**
 * Entrega real de um e-mail pendente (chamado pelo processor de
 * apps/worker, mesmo formato de `deliver` do outbox de negócio). Erro aqui
 * (SES fora do ar, template desconhecido) propaga pra cima — quem decide
 * reentregar é o processor, não este código.
 *
 * MAIL-06 (docs/plan.md): `ConfigurationSetName` é o que liga este envio aos
 * eventos reais de entrega/bounce/complaint (SES → SNS → `POST
 * /webhooks/ses-events`) — sem isso, nenhum evento é publicado pra este
 * e-mail. Devolve o `MessageId` (só prova aceite da API, confirmado na doc
 * oficial da AWS — não entrega real) pro processor gravar como chave de
 * correlação com esses eventos.
 */
export async function sendTransactionalEmail(
  email: EmailOutboxRow,
): Promise<{ messageId: string | undefined }> {
  const render = templates[email.template];
  if (!render) throw new Error(`unknown email template: ${email.template}`);
  const rendered = render(email.payload as never);

  // MAIL-06: SEM default aqui de propósito — diferente de SES_FROM_EMAIL/
  // SES_REGION acima. Um nome "conveniente" só funcionaria depois do `cdk
  // deploy` de infra/cdk/lib/ses-events-stack.ts criar o configuration set
  // de verdade; até lá, mandar um nome que não existe quebra TODO envio de
  // e-mail (erro do SES, "configuration set does not exist") — pior que
  // simplesmente não anexar nenhum. Fica opt-in: só entra quando a env var
  // for definida de propósito, depois da infra existir.
  const configurationSetName = process.env.SES_CONFIGURATION_SET;

  const result = await getSesClient().send(
    new SendEmailCommand({
      FromEmailAddress: process.env.SES_FROM_EMAIL ?? 'TitansHub <noreply@titanshub.com.br>',
      ...(configurationSetName && { ConfigurationSetName: configurationSetName }),
      Destination: { ToAddresses: [email.toEmail] },
      Content: {
        Simple: {
          Subject: { Data: rendered.subject, Charset: 'UTF-8' },
          Body: {
            ...(rendered.html && { Html: { Data: rendered.html, Charset: 'UTF-8' } }),
            Text: { Data: rendered.text, Charset: 'UTF-8' },
          },
        },
      },
    }),
  );
  return { messageId: result.MessageId };
}
