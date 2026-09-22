import { Body, Controller, Get, Param, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { RequireAction } from '../auth/require-action.decorator.js';
import { ZodPipe } from '../common/zod-pipe.js';
import {
  type CreateOrganizationInput,
  type CreateStoreInput,
  createOrganizationSchema,
  createStoreSchema,
} from './dto.js';
import { OrganizationsService } from './organizations.service.js';

@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationsService) {}

  @Post()
  async create(
    @Req() request: FastifyRequest,
    @Body(new ZodPipe(createOrganizationSchema)) body: CreateOrganizationInput,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.organizations.createOrganization(request.authContext.userId, body.name);
  }

  @Get(':organizationId')
  @RequireAction((request) => ({
    kind: 'org:read',
    organizationId: (request.params as { organizationId: string }).organizationId,
  }))
  async get(@Req() request: FastifyRequest, @Param('organizationId') organizationId: string) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.organizations.getOrganization(request.authContext.userId, organizationId);
  }

  @Post(':organizationId/stores')
  @RequireAction((request) => ({
    kind: 'store:create',
    organizationId: (request.params as { organizationId: string }).organizationId,
  }))
  async createStore(
    @Req() request: FastifyRequest,
    @Param('organizationId') organizationId: string,
    @Body(new ZodPipe(createStoreSchema)) body: CreateStoreInput,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.organizations.createStore(request.authContext.userId, organizationId, body.name);
  }

  @Get(':organizationId/stores')
  @RequireAction((request) => ({
    kind: 'org:read',
    organizationId: (request.params as { organizationId: string }).organizationId,
  }))
  async listStores(
    @Req() request: FastifyRequest,
    @Param('organizationId') organizationId: string,
  ) {
    if (!request.authContext) throw new UnauthorizedException();
    return this.organizations.listStores(request.authContext.userId, organizationId);
  }
}
