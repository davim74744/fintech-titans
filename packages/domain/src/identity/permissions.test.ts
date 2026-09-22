import { describe, expect, it } from 'vitest';
import type { AuthContext } from './context.js';
import { authorize } from './permissions.js';

const orgA = 'org_a';
const orgB = 'org_b';
const storeA1 = 'store_a1';

function ctx(overrides: Partial<AuthContext> = {}): AuthContext {
  return {
    userId: 'user_1',
    mfaVerifiedRecently: false,
    orgMemberships: [],
    storeGrants: [],
    platformAssignments: [],
    ...overrides,
  };
}

describe('org scope', () => {
  it('owner manages team and creates stores in their own org', () => {
    const c = ctx({ orgMemberships: [{ organizationId: orgA, role: 'owner' }] });
    expect(authorize(c, { kind: 'org:manage_team', organizationId: orgA })).toBe(true);
    expect(authorize(c, { kind: 'store:create', organizationId: orgA })).toBe(true);
  });

  it('owner of org A cannot manage team or create stores in org B (BOLA)', () => {
    const c = ctx({ orgMemberships: [{ organizationId: orgA, role: 'owner' }] });
    expect(authorize(c, { kind: 'org:manage_team', organizationId: orgB })).toBe(false);
    expect(authorize(c, { kind: 'store:create', organizationId: orgB })).toBe(false);
  });

  it('non-owner org roles read but cannot manage team or create stores', () => {
    for (const role of ['finance', 'developer', 'analyst'] as const) {
      const c = ctx({ orgMemberships: [{ organizationId: orgA, role }] });
      expect(authorize(c, { kind: 'org:read', organizationId: orgA })).toBe(true);
      expect(authorize(c, { kind: 'org:manage_team', organizationId: orgA })).toBe(false);
      expect(authorize(c, { kind: 'store:create', organizationId: orgA })).toBe(false);
    }
  });

  it('owner accesses every store in their org without an explicit grant', () => {
    const c = ctx({ orgMemberships: [{ organizationId: orgA, role: 'owner' }] });
    expect(authorize(c, { kind: 'store:read', organizationId: orgA, storeId: storeA1 })).toBe(true);
  });

  it('non-owner needs an explicit store grant', () => {
    const withoutGrant = ctx({ orgMemberships: [{ organizationId: orgA, role: 'analyst' }] });
    expect(
      authorize(withoutGrant, { kind: 'store:read', organizationId: orgA, storeId: storeA1 }),
    ).toBe(false);

    const withGrant = ctx({
      orgMemberships: [{ organizationId: orgA, role: 'analyst' }],
      storeGrants: [{ organizationId: orgA, storeId: storeA1 }],
    });
    expect(
      authorize(withGrant, { kind: 'store:read', organizationId: orgA, storeId: storeA1 }),
    ).toBe(true);
  });

  it('a store grant in a different org does not leak access (BOLA)', () => {
    const c = ctx({
      orgMemberships: [{ organizationId: orgB, role: 'owner' }],
      storeGrants: [{ organizationId: orgB, storeId: storeA1 }],
    });
    expect(authorize(c, { kind: 'store:read', organizationId: orgA, storeId: storeA1 })).toBe(
      false,
    );
  });

  it('no membership at all denies everything', () => {
    const c = ctx();
    expect(authorize(c, { kind: 'org:read', organizationId: orgA })).toBe(false);
    expect(authorize(c, { kind: 'store:read', organizationId: orgA, storeId: storeA1 })).toBe(
      false,
    );
  });
});

describe('org scope — payouts (ação financeira sensível)', () => {
  it('owner/finance sem elevação recente não reserva nem cancela saque', () => {
    for (const role of ['owner', 'finance'] as const) {
      const c = ctx({
        orgMemberships: [{ organizationId: orgA, role }],
        mfaVerifiedRecently: false,
      });
      expect(
        authorize(c, { kind: 'payout:reserve', organizationId: orgA, requiresRecentMfa: true }),
      ).toBe(false);
      expect(
        authorize(c, { kind: 'payout:cancel', organizationId: orgA, requiresRecentMfa: true }),
      ).toBe(false);
    }
  });

  it('owner/finance com elevação recente reserva e cancela saque na própria org', () => {
    for (const role of ['owner', 'finance'] as const) {
      const c = ctx({
        orgMemberships: [{ organizationId: orgA, role }],
        mfaVerifiedRecently: true,
      });
      expect(
        authorize(c, { kind: 'payout:reserve', organizationId: orgA, requiresRecentMfa: true }),
      ).toBe(true);
      expect(
        authorize(c, { kind: 'payout:cancel', organizationId: orgA, requiresRecentMfa: true }),
      ).toBe(true);
    }
  });

  it('developer/analyst nunca reservam saque, mesmo com elevação recente', () => {
    for (const role of ['developer', 'analyst'] as const) {
      const c = ctx({
        orgMemberships: [{ organizationId: orgA, role }],
        mfaVerifiedRecently: true,
      });
      expect(
        authorize(c, { kind: 'payout:reserve', organizationId: orgA, requiresRecentMfa: true }),
      ).toBe(false);
    }
  });

  it('elevação recente de uma org não autoriza saque em outra org (BOLA)', () => {
    const c = ctx({
      orgMemberships: [{ organizationId: orgA, role: 'owner' }],
      mfaVerifiedRecently: true,
    });
    expect(
      authorize(c, { kind: 'payout:reserve', organizationId: orgB, requiresRecentMfa: true }),
    ).toBe(false);
  });
});

describe('platform scope', () => {
  it('org owner never gets platform access just by being an owner', () => {
    const c = ctx({ orgMemberships: [{ organizationId: orgA, role: 'owner' }] });
    expect(authorize(c, { kind: 'platform:read' })).toBe(false);
    expect(authorize(c, { kind: 'platform:grant_role', requiresRecentMfa: true })).toBe(false);
  });

  it('platform_support and platform_finance can read but never grant/revoke roles', () => {
    for (const role of ['platform_support', 'platform_finance'] as const) {
      const c = ctx({ platformAssignments: [{ role }], mfaVerifiedRecently: true });
      expect(authorize(c, { kind: 'platform:read' })).toBe(true);
      expect(authorize(c, { kind: 'platform:grant_role', requiresRecentMfa: true })).toBe(false);
    }
  });

  it('platform_admin without recent MFA cannot grant or revoke roles', () => {
    const c = ctx({
      platformAssignments: [{ role: 'platform_admin' }],
      mfaVerifiedRecently: false,
    });
    expect(authorize(c, { kind: 'platform:grant_role', requiresRecentMfa: true })).toBe(false);
    expect(authorize(c, { kind: 'platform:revoke_role', requiresRecentMfa: true })).toBe(false);
  });

  it('platform_admin with recent MFA can grant and revoke roles', () => {
    const c = ctx({ platformAssignments: [{ role: 'platform_admin' }], mfaVerifiedRecently: true });
    expect(authorize(c, { kind: 'platform:grant_role', requiresRecentMfa: true })).toBe(true);
    expect(authorize(c, { kind: 'platform:revoke_role', requiresRecentMfa: true })).toBe(true);
  });
});
