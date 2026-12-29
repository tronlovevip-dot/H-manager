export type DiagnosticStepId = 'wifi' | 'gateway' | 'internet' | 'firewall';
export type DiagnosticStepStatus = 'idle' | 'running' | 'ok' | 'warn' | 'fail';
export type DiagnosticActionType =
  | 'open_wifi'
  | 'recheck_portal'
  | 'open_firewall'
  | 'open_support'
  | 'retry';

export interface ConnectionDiagnosticStep {
  id: DiagnosticStepId;
  titleAr: string;
  status: DiagnosticStepStatus;
  detailAr: string;
  latencyMs?: number;
  actionLabelAr?: string;
  actionType?: DiagnosticActionType;
}

export interface ConnectionDiagnosticSnapshot {
  wifiConnected: boolean;
  ssid?: string | null;
  isNitroNetwork: boolean;
  isNativeAndroid: boolean;
  gatewayReachable: boolean;
  gatewayLatencyMs?: number;
  internetReachable: boolean;
  internetLatencyMs?: number;
  firewallActive: boolean;
  firewallBlockedCount: number;
  isVoucherLoggedIn: boolean;
}

export interface ConnectionDiagnosticReport {
  overallTone: 'healthy' | 'attention' | 'blocked';
  summaryAr: string;
  steps: ConnectionDiagnosticStep[];
  primaryAction?: {
    labelAr: string;
    actionType: DiagnosticActionType;
  };
}

export function evaluateConnectionDiagnostics(
  snapshot: ConnectionDiagnosticSnapshot
): ConnectionDiagnosticReport {
  const steps: ConnectionDiagnosticStep[] = [];

  // 1. Wi-Fi Connection
  if (!snapshot.wifiConnected) {
    steps.push({
      id: 'wifi',
      titleAr: 'اتصال شبكة Wi-Fi',
      status: 'fail',
      detailAr: 'الهاتف غير متصل بشبكة واي فاي حالياً. اتصل بشبكة نيترو للمتابعة.',
      actionLabelAr: 'فتح إعدادات Wi-Fi',
      actionType: 'open_wifi',
    });
  } else if (snapshot.isNativeAndroid && !snapshot.isNitroNetwork) {
    steps.push({
      id: 'wifi',
      titleAr: 'اتصال شبكة Wi-Fi',
      status: 'warn',
      detailAr: snapshot.ssid
        ? `أنت متصل بشبكة «${snapshot.ssid}» وليست شبكة نيترو.`
        : 'أنت متصل بشبكة مختلفة عن شبكة نيترو.',
      actionLabelAr: 'تبديل الشبكة',
      actionType: 'open_wifi',
    });
  } else {
    steps.push({
      id: 'wifi',
      titleAr: 'اتصال شبكة Wi-Fi',
      status: 'ok',
      detailAr: snapshot.ssid
        ? `متصل بنجاح بشبكة «${snapshot.ssid}».`
        : 'اتصال الشبكة المحلية نشط ومستقر.',
    });
  }

  // 2. MikroTik Gateway (10.0.0.1)
  if (!snapshot.wifiConnected) {
    steps.push({
      id: 'gateway',
      titleAr: 'بوابة الراوتر (10.0.0.1)',
      status: 'warn',
      detailAr: 'يتطلب الاتصال بشبكة واي فاي أولاً للوصول إلى بوابة نيترو.',
    });
  } else if (snapshot.gatewayReachable) {
    steps.push({
      id: 'gateway',
      titleAr: 'بوابة الراوتر (10.0.0.1)',
      status: 'ok',
      latencyMs: snapshot.gatewayLatencyMs,
      detailAr: snapshot.gatewayLatencyMs
        ? `الراوتر يستجيب بسرعة ممتازة (${snapshot.gatewayLatencyMs} مللي ثانية).`
        : 'بوابة نيترو متاحة وتستجيب بشكل طبيعي.',
    });
  } else if (!snapshot.isNativeAndroid) {
    steps.push({
      id: 'gateway',
      titleAr: 'بوابة الراوتر (10.0.0.1)',
      status: 'warn',
      detailAr: 'أنت تتصفح من خارج شبكة الراوتر المحلية؛ الوصول المباشر لبوابة 10.0.0.1 يعمل داخل شبكة نيترو.',
    });
  } else {
    steps.push({
      id: 'gateway',
      titleAr: 'بوابة الراوتر (10.0.0.1)',
      status: 'fail',
      detailAr: 'تعذر الوصول إلى بوابة الراوتر 10.0.0.1. أعد الاتصال بشبكة نيترو أو عطّل أي VPN خارجي.',
      actionLabelAr: 'إعادة تأكيد البوابة',
      actionType: 'recheck_portal',
    });
  }

  // 3. External Internet / Cloud Reachability
  if (snapshot.internetReachable) {
    steps.push({
      id: 'internet',
      titleAr: 'الوصول للإنترنت والسحابة',
      status: 'ok',
      latencyMs: snapshot.internetLatencyMs,
      detailAr: snapshot.internetLatencyMs
        ? `الإنترنت يعمل بكفاءة (استجابة ${snapshot.internetLatencyMs} مللي ثانية).`
        : 'الاتصال بالإنترنت والخدمات السحابية يعمل بشكل طبيعي.',
    });
  } else if (!snapshot.isVoucherLoggedIn) {
    steps.push({
      id: 'internet',
      titleAr: 'الوصول للإنترنت والسحابة',
      status: 'warn',
      detailAr: 'لم يتم تسجيل الدخول بكرت إنترنت بعد. أدخل رقم الكرت لفتح الإنترنت.',
    });
  } else {
    steps.push({
      id: 'internet',
      titleAr: 'الوصول للإنترنت والسحابة',
      status: 'fail',
      detailAr: 'الكرت مسجّل لكن الإنترنت الخارجي لا يستجيب حالياً. جرّب تأكيد البوابة أو فحص الرصيد.',
      actionLabelAr: 'تأكيد الاتصال',
      actionType: 'recheck_portal',
    });
  }

  // 4. Firewall VPN / Data Protection
  if (snapshot.firewallActive && snapshot.firewallBlockedCount > 0) {
    steps.push({
      id: 'firewall',
      titleAr: 'الجدار الناري وحظر التطبيقات',
      status: 'warn',
      detailAr: `الجدار الناري يحظر ${snapshot.firewallBlockedCount} تطبيق في الخلفية. إذا توقف تطبيق محدد، تحقق من قائمة الحظر.`,
      actionLabelAr: 'مراجعة الجدار الناري',
      actionType: 'open_firewall',
    });
  } else if (snapshot.firewallActive) {
    steps.push({
      id: 'firewall',
      titleAr: 'الجدار الناري وحظر التطبيقات',
      status: 'ok',
      detailAr: 'حماية البيانات مفعّلة بدون حظر لتطبيقاتك الأساسية.',
    });
  } else {
    steps.push({
      id: 'firewall',
      titleAr: 'الجدار الناري وحظر التطبيقات',
      status: 'ok',
      detailAr: 'لا يوجد حظر محلي يمنع التطبيقات من الوصول للإنترنت.',
    });
  }

  const firstFail = steps.find((s) => s.status === 'fail');
  const firstWarn = steps.find((s) => s.status === 'warn');

  if (firstFail) {
    return {
      overallTone: 'blocked',
      summaryAr: firstFail.detailAr,
      steps,
      primaryAction: firstFail.actionType
        ? {
            labelAr: firstFail.actionLabelAr || 'إصلاح سريع',
            actionType: firstFail.actionType,
          }
        : { labelAr: 'التواصل مع الدعم', actionType: 'open_support' },
    };
  }

  if (firstWarn) {
    return {
      overallTone: 'attention',
      summaryAr: firstWarn.detailAr,
      steps,
      primaryAction: firstWarn.actionType
        ? {
            labelAr: firstWarn.actionLabelAr || 'مراجعة الإعداد',
            actionType: firstWarn.actionType,
          }
        : undefined,
    };
  }

  return {
    overallTone: 'healthy',
    summaryAr: 'كل مراحل الاتصال تعمل بسلاسة من الهاتف حتى الإنترنت.',
    steps,
  };
}
