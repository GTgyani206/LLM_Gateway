import type { Plan, Tenant } from '@prisma/client';

export interface PublicTenant {
  id: string;
  email: string;
  name: string;
  plan: Plan;
  createdAt: Date;
}

export function toPublicTenant(
  tenant: Pick<Tenant, 'id' | 'email' | 'name' | 'plan' | 'createdAt'>,
): PublicTenant {
  return {
    id: tenant.id,
    email: tenant.email,
    name: tenant.name,
    plan: tenant.plan,
    createdAt: tenant.createdAt,
  };
}
