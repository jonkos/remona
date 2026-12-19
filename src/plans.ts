export type PlanId = 'free' | 'starter' | 'pro' | 'enterprise';

export type Plan = {
  id: PlanId;
  name: string;
  /** Monthly demo minutes included. */
  monthlyMinutes: number;
  /** Maximum users in the team. */
  seatLimit: number;
  priceMonthly: number;
  checkout: boolean;
};

export const PLANS: Record<PlanId, Plan> = {
  free: { id: 'free', name: 'Free', monthlyMinutes: 300, seatLimit: 3, priceMonthly: 0, checkout: false },
  starter: { id: 'starter', name: 'Starter', monthlyMinutes: 1000, seatLimit: 5, priceMonthly: 29, checkout: false },
  pro: { id: 'pro', name: 'Pro', monthlyMinutes: 3000, seatLimit: 20, priceMonthly: 99, checkout: true },
  enterprise: {
    id: 'enterprise',
    name: 'Enterprise',
    monthlyMinutes: 30000,
    seatLimit: 200,
    priceMonthly: 0,
    checkout: false,
  },
};

export function planOf(plan: string | undefined): Plan {
  return PLANS[(plan as PlanId) || 'free'] || PLANS.free;
}

export function planList(): Plan[] {
  return Object.values(PLANS);
}
