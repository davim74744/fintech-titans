/**
 * Países pro seletor de DDI do campo Celular (cadastro). Não é o conjunto
 * ISO 3166-1 completo (~250 territórios, muitos compartilhando prefixo em
 * blocos como o NANP) — cobre os países mais relevantes pra quem usa esta
 * plataforma, com Brasil primeiro (mercado do produto, plano seção 1: só
 * BRL na v1). O `iso2` também indexa o componente de bandeira
 * (`country-flag-icons/react/3x2` em LoginPage.tsx) — achado real: a
 * primeira versão usava emoji de bandeira (Regional Indicator Symbols do
 * Unicode), mas sem a fonte colorida certa o navegador cai pro fallback de
 * texto (mostra "BR" em vez do desenho da bandeira); SVG embutido não
 * depende de fonte do sistema.
 */
export type Country = {
  iso2: string;
  name: string;
  dial: string;
};

/** Default do seletor (mercado do produto) — const nomeada em vez de
 * `COUNTRIES[0]` porque o projeto liga `noUncheckedIndexedAccess`
 * (plan.md, seção 3.1): indexar o array tiparia `Country | undefined`. */
export const BRAZIL: Country = { iso2: 'BR', name: 'Brasil', dial: '55' };

export const COUNTRIES: Country[] = [
  BRAZIL,
  { iso2: 'US', name: 'Estados Unidos', dial: '1' },
  { iso2: 'CA', name: 'Canadá', dial: '1' },
  { iso2: 'PT', name: 'Portugal', dial: '351' },
  { iso2: 'AR', name: 'Argentina', dial: '54' },
  { iso2: 'UY', name: 'Uruguai', dial: '598' },
  { iso2: 'PY', name: 'Paraguai', dial: '595' },
  { iso2: 'CL', name: 'Chile', dial: '56' },
  { iso2: 'BO', name: 'Bolívia', dial: '591' },
  { iso2: 'PE', name: 'Peru', dial: '51' },
  { iso2: 'CO', name: 'Colômbia', dial: '57' },
  { iso2: 'VE', name: 'Venezuela', dial: '58' },
  { iso2: 'EC', name: 'Equador', dial: '593' },
  { iso2: 'MX', name: 'México', dial: '52' },
  { iso2: 'GB', name: 'Reino Unido', dial: '44' },
  { iso2: 'IE', name: 'Irlanda', dial: '353' },
  { iso2: 'FR', name: 'França', dial: '33' },
  { iso2: 'ES', name: 'Espanha', dial: '34' },
  { iso2: 'DE', name: 'Alemanha', dial: '49' },
  { iso2: 'IT', name: 'Itália', dial: '39' },
  { iso2: 'NL', name: 'Países Baixos', dial: '31' },
  { iso2: 'BE', name: 'Bélgica', dial: '32' },
  { iso2: 'CH', name: 'Suíça', dial: '41' },
  { iso2: 'AT', name: 'Áustria', dial: '43' },
  { iso2: 'SE', name: 'Suécia', dial: '46' },
  { iso2: 'NO', name: 'Noruega', dial: '47' },
  { iso2: 'DK', name: 'Dinamarca', dial: '45' },
  { iso2: 'FI', name: 'Finlândia', dial: '358' },
  { iso2: 'PL', name: 'Polônia', dial: '48' },
  { iso2: 'GR', name: 'Grécia', dial: '30' },
  { iso2: 'RU', name: 'Rússia', dial: '7' },
  { iso2: 'UA', name: 'Ucrânia', dial: '380' },
  { iso2: 'TR', name: 'Turquia', dial: '90' },
  { iso2: 'IL', name: 'Israel', dial: '972' },
  { iso2: 'AE', name: 'Emirados Árabes Unidos', dial: '971' },
  { iso2: 'SA', name: 'Arábia Saudita', dial: '966' },
  { iso2: 'EG', name: 'Egito', dial: '20' },
  { iso2: 'ZA', name: 'África do Sul', dial: '27' },
  { iso2: 'NG', name: 'Nigéria', dial: '234' },
  { iso2: 'KE', name: 'Quênia', dial: '254' },
  { iso2: 'IN', name: 'Índia', dial: '91' },
  { iso2: 'PK', name: 'Paquistão', dial: '92' },
  { iso2: 'CN', name: 'China', dial: '86' },
  { iso2: 'JP', name: 'Japão', dial: '81' },
  { iso2: 'KR', name: 'Coreia do Sul', dial: '82' },
  { iso2: 'SG', name: 'Cingapura', dial: '65' },
  { iso2: 'MY', name: 'Malásia', dial: '60' },
  { iso2: 'ID', name: 'Indonésia', dial: '62' },
  { iso2: 'TH', name: 'Tailândia', dial: '66' },
  { iso2: 'VN', name: 'Vietnã', dial: '84' },
  { iso2: 'PH', name: 'Filipinas', dial: '63' },
  { iso2: 'AU', name: 'Austrália', dial: '61' },
  { iso2: 'NZ', name: 'Nova Zelândia', dial: '64' },
  { iso2: 'CZ', name: 'Tchéquia', dial: '420' },
  { iso2: 'RO', name: 'Romênia', dial: '40' },
  { iso2: 'HU', name: 'Hungria', dial: '36' },
];
