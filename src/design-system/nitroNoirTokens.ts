import type { PortalSubRoute } from '../types/nitroFeatures';

/**
 * NITRO NOIR | LUXURY TECHNOLOGY — Design Token & Isolation Specification
 *
 * Single source of truth for palette allocation, surface hierarchy, typography,
 * motion physics, and strict isolation of protected sections.
 */

export const NITRO_NOIR_IDENTITY = {
  name: 'NITRO NOIR | LUXURY TECHNOLOGY',
  version: '1.0.0',
  scopeAttribute: 'data-noir-scope',
  protectedAttribute: 'data-noir-protected',
  cssNamespace: 'nn-',
} as const;

export const NITRO_NOIR_PALETTE = {
  obsidianBlack: '#06070B',
  midnightNavy: '#0C1220',
  deepCobalt: '#11192C',
  titaniumLight: '#D6E0F0',
  titaniumMid: '#9BA8BC',
  titaniumDark: '#475569',
  champagneGold: '#D4B274',
  champagneGoldBright: '#EBD29D',
  champagneGoldDay: '#A9833C',
  electricCyan: '#00D9F5',
  electricCyanDay: '#0284C7',
  royalViolet: '#7C5CFF',
  royalVioletDay: '#6D28D9',
  emeraldSignal: '#10B981',
  crimsonAlert: '#F43F5E',
  alabasterDay: '#F4F5F9',
  inkDarkPrimary: '#F4F7FC',
  inkDarkSecondary: '#A4B2CC',
  inkDarkMuted: '#6C7B99',
  inkDayPrimary: '#0A0E1A',
  inkDaySecondary: '#3B4661',
  inkDayMuted: '#64718E',
} as const;

/**
 * Disciplined color distribution across the interface to prevent visual noise:
 * - 65% Structural Depth (Obsidian Black & Midnight Navy / Alabaster in Day)
 * - 23% Material Structure (Smoked Glass & Brushed Titanium borders/surfaces)
 * - 8%  Active Technical Signals (Electric Cyan for live network/interactive focus)
 * - 3%  Luxury Prestige Highlights (Champagne Gold for VIP, Admin, Primary Seals)
 * - 1%  Secondary Depth Accents (Royal Violet for telemetry gradients/secondary arcs)
 */
export const NITRO_NOIR_COLOR_BUDGET = {
  structuralDepthPct: 65,
  titaniumMaterialPct: 23,
  electricCyanSignalPct: 8,
  champagneGoldPrestigePct: 3,
  royalVioletSecondaryPct: 1,
} as const;

export type NoirSurfaceVariant =
  | 'smoked'
  | 'midnight'
  | 'titanium'
  | 'floating'
  | 'open';

export type NoirAccentTone = 'cyan' | 'gold' | 'violet' | 'emerald' | 'crimson';

export const NOIR_MOTION = {
  easeLuxury: [0.22, 1, 0.36, 1] as const,
  easeTactile: [0.16, 1, 0.3, 1] as const,
  durations: {
    fast: 0.15,
    base: 0.24,
    slow: 0.42,
  },
  springNav: {
    type: 'spring' as const,
    stiffness: 420,
    damping: 34,
    mass: 0.85,
  },
  layeredEntrance: (index = 0) => ({
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    transition: {
      duration: 0.36,
      delay: Math.min(index * 0.045, 0.22),
      ease: [0.22, 1, 0.36, 1] as const,
    },
  }),
} as const;

/**
 * NON-NEGOTIABLE PROTECTED ROUTES & ASSETS
 * Rewards Hub (هدايا نيترو), Nitro Scratch Cards (بطائق نيترو), Match Predictions (التوقعات),
 * and the original NITRO Logo must NEVER adopt NITRO NOIR overrides.
 */
export const NOIR_PROTECTED_ROUTES: ReadonlyArray<PortalSubRoute> = [
  'rewards',
  'games',
];

export const NOIR_PROTECTED_DOMAINS = [
  'rewards-hub',
  'nitro-scratch-cards',
  'match-predictions',
  'nitro-brand-logo',
] as const;

export type NoirProtectedDomain = (typeof NOIR_PROTECTED_DOMAINS)[number];

export interface NoirRolloutPhase {
  id: string;
  order: number;
  titleAr: string;
  routes: ReadonlyArray<PortalSubRoute>;
  targetComponents: ReadonlyArray<string>;
  isolationRule: string;
}

export const NOIR_ROLLOUT_PHASES: ReadonlyArray<NoirRolloutPhase> = [
  {
    id: 'phase-1-shell',
    order: 1,
    titleAr: 'الغلاف العلوي والسفلي والقائمة الجانبية',
    routes: ['home'],
    targetComponents: [
      'UtilitySideDrawerTrigger (غلاف الشريط فقط — الشعار الأصلي محمي)',
      'BottomNavBar',
      'UtilitySideDrawer',
      'FloatingSupportButton',
      'HudToastStack',
    ],
    isolationRule: 'تطبيق data-noir-scope="true" على الشريطين دون المساس بـ SPLASH_LOGO_SRC أو data-testid',
  },
  {
    id: 'phase-2-home-cockpit',
    order: 2,
    titleAr: 'واجهة القيادة الرئيسية (Home Command Center)',
    routes: ['home', 'voucher-vault'],
    targetComponents: [
      'VoucherCommandDeck',
      'LiveSessionTelemetry',
      'SpeedSelectorGrid',
      'DataSaverModule',
      'BroadcastTickerBar',
      'WeeklyWinnerHomeBanner',
      'UtilityActionGrid',
    ],
    isolationRule: 'استخدام تكوينات مفتوحة (.nn-surface-open) مع لوحات زجاج مدخّن وتيتانيوم مع الحفاظ على CyberEngineerSignature',
  },
  {
    id: 'phase-3-consumption-more-settings',
    order: 3,
    titleAr: 'مركز الاستهلاك والمزيد والإعدادات والحساب والدعم',
    routes: ['usage-analytics', 'app-usage', 'more', 'settings', 'profile', 'chat'],
    targetComponents: [
      'ConsumptionHubView',
      'UsageAnalyticsView',
      'AppDataUsageView',
      'ConsumingAppsChart',
      'SubscriberMoreAndSettings',
      'ProfileAuthView',
      'SupportChatView',
      'InfoBottomSheets',
    ],
    isolationRule: 'تغليف كل شاشة مسموح بتعديلها بـ <NoirScope> واستبدال مفاتيح التشغيل وأشرطة الاستهلاك بـ NoirSwitch وNoirProgressBar',
  },
  {
    id: 'phase-4-admin-command',
    order: 4,
    titleAr: 'مركز القيادة الإدارية العليا (MT Admin Studio)',
    routes: ['admin'],
    targetComponents: [
      'AdminDashboardView',
      'AdminControlHub',
      'AdminCustomersSection + الأقسام الـ 12 الأخرى',
    ],
    isolationRule: 'تخصيص لهجة Champagne Gold + Obsidian للوحات الإدارة مع تدرّج قراءة عالي الكثافة',
  },
];

export function isProtectedNoirRoute(route: PortalSubRoute): boolean {
  return NOIR_PROTECTED_ROUTES.includes(route);
}

export function resolveNoirScopeForRoute(
  route: PortalSubRoute,
  enabledRoutes?: ReadonlySet<PortalSubRoute>
): 'luxury' | 'protected' | 'legacy' {
  if (isProtectedNoirRoute(route)) {
    return 'protected';
  }
  if (!enabledRoutes || enabledRoutes.has(route)) {
    return 'luxury';
  }
  return 'legacy';
}

export function clampNoirPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

export function getRolloutPhaseForRoute(
  route: PortalSubRoute
): NoirRolloutPhase | null {
  if (isProtectedNoirRoute(route)) return null;
  return (
    NOIR_ROLLOUT_PHASES.find((phase) => phase.routes.includes(route)) ?? null
  );
}
