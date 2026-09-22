import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import { TurnstileSettingsService } from '../turnstile/turnstile-settings.service.js';

/**
 * Uma rota só pra todas as configs públicas do site (Turnstile hoje, mais
 * feature flags/config pública no futuro) — pedido do usuário: em vez de uma
 * rota `GET` por feature, uma página pública (login, checkout, o que vier)
 * faz UMA chamada e lê tudo que precisa, mesmo se o número de configs
 * públicas crescer bastante conforme o projeto cresce.
 *
 * Continua público de propósito (mesmo motivo do antigo GET
 * /api/turnstile-config): a tela de login precisa disto antes de qualquer
 * sessão existir. Escrita continua por feature (PATCH /api/turnstile-config
 * etc.) — cada admin edita uma coisa de cada vez, agregar leitura não
 * significa agregar escrita.
 *
 * Cada campo aqui é a leitura pública de um serviço que já existe (nunca uma
 * tabela/schema genérico de "configurações" — RLS e forma dos dados variam
 * por feature, então cada uma mantém sua própria tabela tipada; só a
 * resposta HTTP é que agrega).
 */
@Controller('public-config')
@Public()
export class PublicConfigController {
  constructor(private readonly turnstile: TurnstileSettingsService) {}

  @Get()
  async getPublicConfig() {
    // Quando entrar uma segunda config pública, buscar as duas com
    // `Promise.all` em vez de sequencial.
    return { turnstile: await this.turnstile.getPublicConfig() };
  }
}
