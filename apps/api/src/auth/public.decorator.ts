import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Isenta uma rota do SessionGuard global. Negar por padrão é a regra; isto é a exceção explícita. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
