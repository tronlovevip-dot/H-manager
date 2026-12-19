import type { SpeedOption } from '../types/hotspot';

/**
 * Centralized MikroTik Hotspot Speed & Google Updates Configuration.
 *
 * Single source of truth for:
 * - Router Base URLs (`http://10.0.0.1` default, `http://www.n.net` supported alternate)
 * - Original MikroTik `SPEED_OPTIONS` values
 * - Google Updates Blocker protocol flags (`*yes**` / `*no**`) — easily flippable in one place
 * - Unified Arabic display labels across both Login and Status screens (preventing semantic inversion)
 */

export const DEFAULT_ROUTER_BASE_URL = 'http://10.0.0.1';
export const ALTERNATE_ROUTER_BASE_URL = 'http://www.n.net';

export const ALLOWED_ROUTER_HOSTS = ['10.0.0.1', 'www.n.net'] as const;

/**
 * MikroTik `domain` second-segment values for Google Updates control.
 * Flip these two constants here if a router script uses inverted semantics.
 */
export const GOOGLE_UPDATES_STOPPED_VALUE = '*yes**' as const;
export const GOOGLE_UPDATES_ACTIVE_VALUE = '*no**' as const;

export type GoogleUpdatesProtocolValue =
  | typeof GOOGLE_UPDATES_STOPPED_VALUE
  | typeof GOOGLE_UPDATES_ACTIVE_VALUE;

export const SPEED_COOKIE_NAME = 'speed';
export const SPEED_COOKIE_DAYS = 30;
export const ACTIVE_CARD_STORAGE_KEY = 'nitro_active_hotspot_card_v1';
export const LAST_SPEED_STORAGE_KEY = 'nitro_hotspot_preferred_speed_v1';
export const SWITCH_RELOGIN_DELAY_MS = 500;
export const STATUS_POLL_INTERVAL_MS = 1000;
export const HOTSPOT_HTTP_TIMEOUT_MS = 5000;

/**
 * Exact MikroTik Hotspot speed tiers matching the original router configuration.
 * Default remains `1M/2M` (Slow Speed) matching the existing portal default.
 */
export const SPEED_OPTIONS: readonly SpeedOption[] = [
  {
    name: 'Manager/خاص بالأدارة',
    value: '',
    default: false,
    visible: true,
  },
  {
    name: 'Eco Speed/512k-M1/اقتصادي',
    value: '1M/1M',
    default: false,
    visible: true,
  },
  {
    name: 'Slow Speed/1M-2M/بطيئ',
    value: '1M/2M',
    default: true,
    visible: true,
  },
  {
    name: 'Normal Speed/2M-4M/متوسط',
    value: '2M/4M',
    default: false,
    visible: true,
  },
  {
    name: 'High Speed/4M-8M/عالي',
    value: '4M/8M',
    default: false,
    visible: true,
  },
  {
    name: 'Nitro Speed/بلا حدود',
    value: '0M/0M',
    default: false,
    visible: true,
  },
];

export interface GoogleUpdatesDisplayCopy {
  titleAr: string;
  stateLabelAr: string;
  detailAr: string;
  protocolValue: GoogleUpdatesProtocolValue;
}

/**
 * Unified Arabic copy for the "Stop Google Updates" toggle in BOTH the Login
 * screen and the Connected Status screen, guaranteeing identical semantics
 * (`stopped === true` => `*yes**` => updates blocked; `stopped === false` => `*no**` => updates active).
 */
export function getGoogleUpdatesDisplayCopy(
  updatesStopped: boolean
): GoogleUpdatesDisplayCopy {
  if (updatesStopped) {
    return {
      titleAr: 'إيقاف تحديثات جوجل',
      stateLabelAr: 'مُفعّل (التحديثات موقوفة)',
      detailAr: 'تم إيقاف تحديثات جوجل التلقائية لحماية رصيد الكرت',
      protocolValue: GOOGLE_UPDATES_STOPPED_VALUE,
    };
  }
  return {
    titleAr: 'إيقاف تحديثات جوجل',
    stateLabelAr: 'غير مُفعّل (التحديثات تعمل)',
    detailAr: 'فعّل هذا الخيار لإيقاف تحديثات جوجل التلقائية والحفاظ على الرصيد',
    protocolValue: GOOGLE_UPDATES_ACTIVE_VALUE,
  };
}

export function updatesBooleanToProtocolValue(
  updatesStopped: boolean
): GoogleUpdatesProtocolValue {
  return updatesStopped
    ? GOOGLE_UPDATES_STOPPED_VALUE
    : GOOGLE_UPDATES_ACTIVE_VALUE;
}

export function protocolValueToUpdatesBoolean(
  rawValue: string | undefined | null
): boolean | undefined {
  const cleaned = (rawValue ?? '').trim();
  if (!cleaned) return undefined;
  if (cleaned === GOOGLE_UPDATES_STOPPED_VALUE) return true;
  if (cleaned === GOOGLE_UPDATES_ACTIVE_VALUE) return false;
  return undefined;
}
