export type HydrationRole = 'guest' | 'subscriber' | 'admin_mt';

export type LocalStoreGroup =
  | 'daily_usage'
  | 'used_vouchers'
  | 'voucher_sessions'
  | 'support_threads'
  | 'wheel_winners'
  | 'sync_queue'
  | 'admin_customers'
  | 'customer_voucher_usages'
  | 'prize_vouchers_encrypted'
  | 'db_metrics'
  | 'weekly_top_consumers'
  | 'reset_epoch';

const SUBSCRIBER_STORES: ReadonlyArray<LocalStoreGroup> = [
  'daily_usage',
  'used_vouchers',
  'voucher_sessions',
  'support_threads',
  'wheel_winners',
  'sync_queue',
];

const ADMIN_STORES: ReadonlyArray<LocalStoreGroup> = [
  ...SUBSCRIBER_STORES,
  'admin_customers',
  'customer_voucher_usages',
  'prize_vouchers_encrypted',
  'db_metrics',
  'weekly_top_consumers',
  'reset_epoch',
];

export function resolveHydrationRole(params: {
  isVerifiedSession: boolean;
  isCloudAdmin: boolean;
}): HydrationRole {
  if (!params.isVerifiedSession) return 'guest';
  if (params.isCloudAdmin) return 'admin_mt';
  return 'subscriber';
}

export function getStoreGroupsForRole(
  role: HydrationRole
): ReadonlyArray<LocalStoreGroup> {
  if (role === 'guest') return [];
  if (role === 'subscriber') return SUBSCRIBER_STORES;
  return ADMIN_STORES;
}

export function shouldHydrateStoreGroup(
  role: HydrationRole,
  group: LocalStoreGroup
): boolean {
  return getStoreGroupsForRole(role).includes(group);
}
