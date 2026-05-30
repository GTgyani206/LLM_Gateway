import type { Plan } from '@prisma/client';

export type AppEnv = {
  Variables: {
    requestId: string;
    tenantId: string;
    tenantPlan: Plan;
  };
};
