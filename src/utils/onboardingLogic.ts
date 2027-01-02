export type OnboardingSlideId =
  | 'voucher'
  | 'analytics'
  | 'rewards'
  | 'network'
  | 'support';

export interface OnboardingHotspot {
  id: string;
  number: number;
  /** Short crisp label shown next to the pointer arrow on the screen */
  arrowLabelAr: string;
  titleAr: string;
  detailAr: string;
}

export interface OnboardingStepItem {
  number: number;
  titleAr: string;
  descriptionAr: string;
}

export interface OnboardingSlide {
  id: OnboardingSlideId;
  chapterNumber: string;
  categoryAr: string;
  screenBadgeAr: string;
  titleAr: string;
  subtitleAr: string;
  proTipAr: string;
  hotspots: OnboardingHotspot[];
  steps: OnboardingStepItem[];
}

export const ONBOARDING_SLIDES: OnboardingSlide[] = [
  {
    id: 'voucher',
    chapterNumber: '01',
    categoryAr: 'دخول الكرت',
    screenBadgeAr: 'الشاشة الرئيسية — لوحة دخول الكرت',
    titleAr: 'كيف تدخل بالكرت وتضبط سرعتك؟',
    subtitleAr:
      'أدخل الكرت في الخانات الثمان عبر الكتابة أو QR أو اللوحة التكتيكية، ثم اختر السرعة واضغط زر البصمة.',
    proTipAr:
      'استخدم «لوحة الأرقام التكتيكية» لكتابة الأرقام والحروف، واحفظ كروتك القادمة في «كروتي الاحتياطية»، وفعّل «إيقاف تحديثات جوجل» لحفظ رصيدك.',
    hotspots: [
      {
        id: 'voucher-input-qr',
        number: 1,
        arrowLabelAr: 'أدوات الكرت والخانات',
        titleAr: 'شريط الأدوات والخانات الثمان',
        detailAr:
          'أعلى الكرت تجد: مسح QR، لوحة الأرقام التكتيكية (أرقام وحروف)، «كروتي الاحتياطية»، و«الكروت المحفوظة» — مع 8 خانات واضحة وزر «تصفير».',
      },
      {
        id: 'voucher-speed',
        number: 2,
        arrowLabelAr: 'قرص سرعة الإنترنت',
        titleAr: 'اختيار السرعة وتحديثات جوجل',
        detailAr:
          'اختر السرعة من القرص: اقتصادي (1M)، بطيء (2M)، متوسط (4M)، عالي (8M)، نيترو (MAX)، أو الإدارة (VIP) — وأسفله زر «إيقاف تحديثات جوجل».',
      },
      {
        id: 'voucher-submit',
        number: 3,
        arrowLabelAr: 'اضغط هنا للدخول',
        titleAr: 'زر تسجيل الدخول بالبصمة',
        detailAr:
          'اضغط زر البصمة لتفعيل الكرت فوراً والانتقال إلى لوحة الرصيد والوقت المتبقي.',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'أدخل الكرت بالأدوات السريعة',
        descriptionAr:
          'امسح QR أو افتح اللوحة التكتيكية أو اختر كرتاً من «كروتي الاحتياطية» أو «الكروت المحفوظة».',
      },
      {
        number: 2,
        titleAr: 'حدد السرعة المناسبة من القرص',
        descriptionAr:
          'اختر بين اقتصادي 1M وحتى نيترو MAX، ويمكنك تفعيل «إيقاف تحديثات جوجل».',
      },
      {
        number: 3,
        titleAr: 'اضغط زر البصمة لتسجيل الدخول',
        descriptionAr: 'يتصل جهازك فوراً وتظهر لك لوحة الرصيد والوقت المتبقي.',
      },
    ],
  },
  {
    id: 'analytics',
    chapterNumber: '02',
    categoryAr: 'الاستهلاك والتوفير',
    screenBadgeAr: 'تبويب الاستهلاك — أقسام الاستهلاك',
    titleAr: 'كيف تتابع استهلاكك وتمنع هدر الرصيد؟',
    subtitleAr:
      'من تبويب «الاستهلاك» في الشريط السفلي تفتح أقسام: الكل معاً، التطبيقات، والكروت.',
    proTipAr:
      'داخل قسم «التطبيقات» ستجد الجدار الناري الذكي بملفات جاهزة بنقرة واحدة، ومن «الإعدادات ← كل الإعدادات» فعّل التنبيهات قبل نفاد الرصيد.',
    hotspots: [
      {
        id: 'analytics-balance',
        number: 1,
        arrowLabelAr: 'أقسام الاستهلاك (3)',
        titleAr: 'قائمة تبويب الاستهلاك',
        detailAr:
          'اضغط «الاستهلاك» أسفل الشاشة للتبديل بين: «الكل معاً» (نظرة شاملة)، «التطبيقات» (التطبيقات والجدار الناري)، و«الكروت» (سجل الاستهلاك).',
      },
      {
        id: 'analytics-apps',
        number: 2,
        arrowLabelAr: 'التطبيقات والجدار الناري',
        titleAr: 'استهلاك التطبيقات والجدار الناري',
        detailAr:
          'اعرف فوراً أي تطبيق يسحب بياناتك وتحكم فيه عبر ملفات الجدار الناري الذكي للحد من الاستهلاك في الخلفية.',
      },
      {
        id: 'analytics-alerts',
        number: 3,
        arrowLabelAr: 'سجل الكروت والتنبيهات',
        titleAr: 'سجل الكروت والتنبيهات الذكية',
        detailAr:
          'راجع استهلاك كروتك السابقة، واضبط التنبيهات والإشعار الذكي من «الإعدادات ← كل الإعدادات».',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'افتح تبويب «الاستهلاك» بالأسفل',
        descriptionAr: 'تظهر لك قائمة سريعة فيها: الكل معاً، التطبيقات، والكروت.',
      },
      {
        number: 2,
        titleAr: 'افحص التطبيقات وفعّل الجدار الناري',
        descriptionAr: 'راقب أكثر التطبيقات سحباً وحدّد الوضع المناسب لحفظ باقتك.',
      },
      {
        number: 3,
        titleAr: 'راجع سجل الكروت واضبط التنبيهات',
        descriptionAr: 'تابع كروتك السابقة وفعّل الإشعار الذكي من «كل الإعدادات».',
      },
    ],
  },
  {
    id: 'rewards',
    chapterNumber: '03',
    categoryAr: 'هدايا نيترو',
    screenBadgeAr: 'تبويب هدايا نيترو وربح النقاط',
    titleAr: 'كيف تجمع النقاط وتربح كروتاً مجانية؟',
    subtitleAr:
      'افتح تبويب «هدايا نيترو» بالأسفل للوصول إلى بطائق نيترو، توقعات المباريات، سجل النقاط، وملخص الهدايا.',
    proTipAr:
      'كل كرت مجاني أو هدية تفوز بها تُحفظ داخل «صندوق الهدايا» لتنسخ كودها أو تستخدمها بضغطة واحدة.',
    hotspots: [
      {
        id: 'rewards-attempts',
        number: 1,
        arrowLabelAr: 'أقسام هدايا نيترو',
        titleAr: 'قائمة هدايا نيترو وربح النقاط',
        detailAr:
          'تضم القائمة: «بطائق نيترو» (جوائز فورية)، «توقعات المباريات» (تخمين ونقاط فوز)، «سجل النقاط» (المتصدرون والسجل)، و«ملخص الهدايا».',
      },
      {
        id: 'rewards-card',
        number: 2,
        arrowLabelAr: 'اكشط بطاقة نيترو',
        titleAr: 'بطائق نيترو للكشط الفوري',
        detailAr:
          'استخدم نقاط نيترو التي تجمعها من التوقعات والإعلانات لكشط البطاقة وكشف هديتك الفورية.',
      },
      {
        id: 'rewards-giftbox',
        number: 3,
        arrowLabelAr: 'جوائزك في صندوق الهدايا',
        titleAr: 'صندوق الهدايا داخل حسابك',
        detailAr:
          'افتح زر حسابك بالأعلى ثم «صندوق الهدايا» لاستعراض الأكواد التي ربحتها ونسخها أو الدخول بها في أي وقت.',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'افتح تبويب «هدايا نيترو» بالأسفل',
        descriptionAr: 'اختر بطائق نيترو أو توقعات المباريات أو سجل النقاط والمتصدرين.',
      },
      {
        number: 2,
        titleAr: 'اجمع النقاط واكشط البطاقة',
        descriptionAr: 'اكشف جائزتك الفورية لتُسجَّل تلقائياً ضمن رصيد هداياك.',
      },
      {
        number: 3,
        titleAr: 'استخدم الجائزة من «صندوق الهدايا»',
        descriptionAr: 'انسخ كود الكرت أو اضغط استخدامه للاتصال مباشرة.',
      },
    ],
  },
  {
    id: 'network',
    chapterNumber: '04',
    categoryAr: 'القائمة والمزيد',
    screenBadgeAr: 'القائمة (☰) + المزيد + الشريط السفلي',
    titleAr: 'الأسعار، أماكن البيع، البث وحماية الكروت',
    subtitleAr:
      'القائمة (☰) للأسعار ونقاط البيع، و«المزيد» للبث المباشر وحماية الكروت، عبر شريط سفلي من 6 أقسام.',
    proTipAr:
      'داخل «أماكن البيع» ابحث عن أقرب بقالة بسرعة، ومن «المزيد» افتح «حماية الكروت» في قسم خاص ومستقل.',
    hotspots: [
      {
        id: 'network-drawer',
        number: 1,
        arrowLabelAr: 'الأسعار وأماكن البيع',
        titleAr: 'القائمة المنسدلة (☰)',
        detailAr:
          'اضغط أيقونة القائمة (☰) أعلى اليسار لتصفح «أسعار الكروت»، «أماكن البيع»، «الشبكة والتواصل»، وزر «تعليمات».',
      },
      {
        id: 'network-more',
        number: 2,
        arrowLabelAr: 'البث وحماية الكروت',
        titleAr: 'خدمات إضافية داخل «المزيد»',
        detailAr:
          'اضغط تبويب «المزيد» بالأسفل للوصول إلى «البث المباشر» للمباريات والقنوات، و«حماية الكروت» كقسم خاص ومستقل.',
      },
      {
        id: 'network-tabs',
        number: 3,
        arrowLabelAr: 'شريط التنقل (6 أقسام)',
        titleAr: 'شريط التنقل السفلي العائم',
        detailAr:
          'تنقّل بسهولة بيد واحدة بين: الرئيسية، الاستهلاك، هدايا نيترو، الدعم، المزيد، والإعدادات.',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'اضغط القائمة (☰) أعلى اليسار',
        descriptionAr: 'تصفح أسعار الكروت وأماكن البيع وبيانات التواصل مع الشبكة.',
      },
      {
        number: 2,
        titleAr: 'افتح «المزيد» للخدمات الإضافية',
        descriptionAr: 'ستجد «البث المباشر» و«حماية الكروت» في قائمة واحدة واضحة.',
      },
      {
        number: 3,
        titleAr: 'تنقّل من الشريط السفلي الموحّد',
        descriptionAr: 'الأقسام الستة تفتح قوائم سريعة منظّمة دون ازدحام الشاشة.',
      },
    ],
  },
  {
    id: 'support',
    chapterNumber: '05',
    categoryAr: 'الدعم والمظهر',
    screenBadgeAr: 'تبويب الدعم + الإعدادات + القائمة (☰)',
    titleAr: 'الدعم بالصوت والصور، المظهر، وإعادة الشرح',
    subtitleAr:
      'راسل الإدارة من تبويب «الدعم»، بدّل الوضع النهاري/الليلي من «الإعدادات»، وأعد الشرح من «تعليمات».',
    proTipAr:
      'تبديل الوضع النهاري والليلي موجود الآن داخل قائمة «الإعدادات ← إعدادات سريعة» ليبقى الشريط العلوي هادئاً ومنظماً.',
    hotspots: [
      {
        id: 'support-profile',
        number: 1,
        arrowLabelAr: 'الاتصال وحسابك بالأعلى',
        titleAr: 'الشريط العلوي المبسط',
        detailAr:
          'يعرض شعار NITRO يميناً، وحالة الاتصال، وزر حسابك لتعديل الاسم والصورة وصندوق الهدايا، والقائمة (☰) يساراً.',
      },
      {
        id: 'support-chat',
        number: 2,
        arrowLabelAr: 'محادثة نص وصور وصوت',
        titleAr: 'تبويب «الدعم» والزر العائم',
        detailAr:
          'راسل إدارة الشبكة MT مباشرة عبر الرسائل النصية أو إرفاق الصور أو تسجيل الرسائل الصوتية مع مشغل واضح.',
      },
      {
        id: 'support-guide',
        number: 3,
        arrowLabelAr: 'المظهر السريع وتعليمات',
        titleAr: 'الإعدادات السريعة وزر «تعليمات»',
        detailAr:
          'من «الإعدادات» بدّل الوضع النهاري والليلي والأذونات وفحص التحديثات، ولإعادة الشرح افتح (☰) واضغط «تعليمات».',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'تحكّم بحسابك من الشريط العلوي',
        descriptionAr: 'اضغط اسمك لتعديل البيانات والصورة وفتح صندوق الهدايا.',
      },
      {
        number: 2,
        titleAr: 'افتح «الدعم» أو الزر العائم للمساعدة',
        descriptionAr: 'أرسل نصاً أو صورة أو رسالة صوتية لتصلك الإجابة فوراً.',
      },
      {
        number: 3,
        titleAr: 'بدّل المظهر من «الإعدادات» وأعد الشرح',
        descriptionAr: 'الوضع النهاري/الليلي في «الإعدادات»، وزر «تعليمات» داخل القائمة (☰).',
      },
    ],
  },
];

const SEEN_STORAGE_PREFIX = 'nitro_onboarding_seen_v1_';
const PENDING_STORAGE_PREFIX = 'nitro_onboarding_pending_v1_';

function normalizeUid(uid: string | null | undefined): string {
  return (uid ?? '').trim();
}

export function hasSeenAccountOnboarding(uid: string | null | undefined): boolean {
  const cleanUid = normalizeUid(uid);
  if (!cleanUid || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(`${SEEN_STORAGE_PREFIX}${cleanUid}`) === '1';
  } catch {
    return false;
  }
}

export function markAccountOnboardingSeen(uid: string | null | undefined): void {
  const cleanUid = normalizeUid(uid);
  if (!cleanUid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${SEEN_STORAGE_PREFIX}${cleanUid}`, '1');
    window.localStorage.removeItem(`${PENDING_STORAGE_PREFIX}${cleanUid}`);
  } catch {
    // Ignore storage restrictions
  }
}

export function markAccountOnboardingPending(uid: string | null | undefined): void {
  const cleanUid = normalizeUid(uid);
  if (!cleanUid || typeof window === 'undefined') return;
  try {
    if (window.localStorage.getItem(`${SEEN_STORAGE_PREFIX}${cleanUid}`) === '1') {
      return;
    }
    window.localStorage.setItem(`${PENDING_STORAGE_PREFIX}${cleanUid}`, '1');
  } catch {
    // Ignore storage restrictions
  }
}

export function isAccountOnboardingPending(uid: string | null | undefined): boolean {
  const cleanUid = normalizeUid(uid);
  if (!cleanUid || typeof window === 'undefined') return false;
  try {
    return (
      window.localStorage.getItem(`${PENDING_STORAGE_PREFIX}${cleanUid}`) === '1' &&
      window.localStorage.getItem(`${SEEN_STORAGE_PREFIX}${cleanUid}`) !== '1'
    );
  } catch {
    return false;
  }
}
