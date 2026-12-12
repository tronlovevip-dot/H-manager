import type {
  SmartAlertEvent,
  SmartAlertSensitivity,
  SmartAlertSettings,
  SmartAlertSeverity,
} from '../types/nitroFeatures';

export const DEFAULT_SMART_ALERT_SETTINGS: SmartAlertSettings = {
  enabled: true,
  minThresholdMb: 120,
  windowMinutes: 15,
  sensitivity: 'medium',
  foregroundMonitorEnabled: false,
  cooldownMinutes: 20,
  monitoredPackages: [],
  excludedPackages: [],
  quotaAlertEnabled: true,
  quotaWarningPercent: 20,
  timeAlertEnabled: true,
  timeWarningMinutes: 15,
  soundAlertsEnabled: true,
};

export interface AppConsumptionSample {
  packageName: string;
  appName: string;
  consumedBytesInWindow: number;
  baselineBytesPerWindow: number;
}

export interface EvaluateSmartAlertsInput {
  samples: AppConsumptionSample[];
  settings: SmartAlertSettings;
  quotaPercentRemaining: number | null;
  nowMillis: number;
  recentEvents: SmartAlertEvent[];
}

export function getSensitivitySpikeMultiplier(
  sensitivity: SmartAlertSensitivity
): number {
  switch (sensitivity) {
    case 'high':
      return 1.35;
    case 'low':
      return 2.4;
    case 'medium':
    default:
      return 1.75;
  }
}

export function getSeverityRank(severity: SmartAlertSeverity): number {
  switch (severity) {
    case 'quota-low':
      return 4;
    case 'rapid-drain':
      return 3;
    case 'high':
      return 2;
    case 'normal':
    default:
      return 1;
  }
}

export function isAppAlertInCooldown(params: {
  packageName: string;
  severity: SmartAlertSeverity;
  nowMillis: number;
  cooldownMinutes: number;
  recentEvents: SmartAlertEvent[];
}): boolean {
  const cooldownMs = Math.max(1, params.cooldownMinutes) * 60_000;
  return params.recentEvents.some(
    (ev) =>
      ev.packageName === params.packageName &&
      ev.severity === params.severity &&
      params.nowMillis - ev.triggeredAtMillis < cooldownMs
  );
}

export function evaluateSmartAlerts(
  input: EvaluateSmartAlertsInput
): {
  triggeredEvents: SmartAlertEvent[];
  highestSeverity: SmartAlertSeverity;
} {
  const { settings, samples, quotaPercentRemaining, nowMillis, recentEvents } =
    input;

  if (!settings.enabled) {
    return { triggeredEvents: [], highestSeverity: 'normal' };
  }

  const thresholdBytes = Math.max(10, settings.minThresholdMb) * 1024 * 1024;
  const windowMinutes = Math.max(1, settings.windowMinutes);
  const multiplier = getSensitivitySpikeMultiplier(settings.sensitivity);
  const monitoredSet = new Set(settings.monitoredPackages);
  const excludedSet = new Set(settings.excludedPackages);
  const quotaThresholdPct = Math.max(5, Math.min(80, settings.quotaWarningPercent ?? 20));
  const quotaAlertEnabled = settings.quotaAlertEnabled !== false;

  const triggered: SmartAlertEvent[] = [];

  for (const sample of samples) {
    if (excludedSet.has(sample.packageName)) continue;
    if (monitoredSet.size > 0 && !monitoredSet.has(sample.packageName)) {
      continue;
    }

    const bytesInWin = Math.max(0, Math.floor(sample.consumedBytesInWindow));
    if (bytesInWin < thresholdBytes) continue;

    const ratePerMin = bytesInWin / windowMinutes;
    const baseline = Math.max(0, sample.baselineBytesPerWindow);
    const isSpikeVsBaseline =
      baseline > 0 ? bytesInWin >= baseline * multiplier : false;
    const isRapidDrain =
      bytesInWin >= thresholdBytes * 2 ||
      (baseline > 0 && bytesInWin >= baseline * (multiplier + 0.8));

    let severity: SmartAlertSeverity = 'normal';
    if (
      quotaAlertEnabled &&
      quotaPercentRemaining !== null &&
      quotaPercentRemaining <= quotaThresholdPct &&
      bytesInWin >= thresholdBytes
    ) {
      severity = 'quota-low';
    } else if (isRapidDrain) {
      severity = 'rapid-drain';
    } else if (isSpikeVsBaseline || bytesInWin >= thresholdBytes) {
      severity = 'high';
    }

    if (severity === 'normal') continue;

    const inCooldown = isAppAlertInCooldown({
      packageName: sample.packageName,
      severity,
      nowMillis,
      cooldownMinutes: settings.cooldownMinutes,
      recentEvents,
    });
    if (inCooldown) continue;

    const mbInWin = Math.round((bytesInWin / (1024 * 1024)) * 10) / 10;
    const mbPerMin = Math.round((ratePerMin / (1024 * 1024)) * 10) / 10;

    const titleAr =
      severity === 'quota-low'
        ? `الرصيد على وشك النفاد أثناء تشغيل ${sample.appName}`
        : severity === 'rapid-drain'
        ? `استهلاك سريع جداً من ${sample.appName}`
        : `استهلاك مرتفع من ${sample.appName}`;

    const messageAr =
      severity === 'quota-low'
        ? `استهلك ${sample.appName} نحو ${mbInWin} MB خلال ${windowMinutes} دقيقة مع تبقي ${quotaPercentRemaining ?? 0}% فقط من رصيد الكرت.`
        : `استهلك ${sample.appName} نحو ${mbInWin} MB خلال ${windowMinutes} دقيقة بمعدل ${mbPerMin} MB/دقيقة.`;

    triggered.push({
      id: `alert-${sample.packageName}-${severity}-${nowMillis}`,
      packageName: sample.packageName,
      appName: sample.appName,
      severity,
      consumedBytesInWindow: bytesInWin,
      rateBytesPerMinute: Math.round(ratePerMin),
      quotaPercentRemaining,
      titleAr,
      messageAr,
      triggeredAtMillis: nowMillis,
    });
  }

  triggered.sort(
    (a, b) => getSeverityRank(b.severity) - getSeverityRank(a.severity)
  );

  const highestSeverity =
    triggered[0]?.severity ??
    (quotaPercentRemaining !== null && quotaPercentRemaining <= 15
      ? 'quota-low'
      : 'normal');

  return {
    triggeredEvents: triggered,
    highestSeverity,
  };
}
