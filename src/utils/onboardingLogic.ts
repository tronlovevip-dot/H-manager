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
    screenBadgeAr: 'الشاشة الرئيسية — إدخال الكرت',
    titleAr: 'كيف تتصل بالإنترنت بالكرت؟',
    subtitleAr:
      'من الشاشة الرئيسية أدخل رقم الكرت أو امسحه بالكاميرا واضغط تسجيل الدخول.',
    proTipAr:
      'فعّل «تذكّر الكرت» حتى لا تضطر لإعادة كتابة الرقم في كل مرة.',
    hotspots: [
      {
        id: 'voucher-input-qr',
        number: 1,
        arrowLabelAr: 'اكتب الرقم أو امسح QR',
        titleAr: 'حقل الكرت وزر ماسح QR',
        detailAr:
          'اكتب رقم كرت الإنترنت هنا، أو اضغط أيقونة الكاميرا لمسح رمز QR المطبوع على الكرت تلقائياً.',
      },
      {
        id: 'voucher-speed',
        number: 2,
        arrowLabelAr: 'اختر سرعة التصفح',
        titleAr: 'اختيار سرعة الاتصال',
        detailAr:
          'اختر السرعة التي تناسبك (اقتصادية لتوفير الرصيد أو عالية للتحميل والبث).',
      },
      {
        id: 'voucher-submit',
        number: 3,
        arrowLabelAr: 'اضغط هنا للاتصال',
        titleAr: 'زر تسجيل الدخول',
        detailAr:
          'بعد الضغط سيتصل جهازك فوراً وتظهر لك لوحة الرصيد والوقت المتبقي.',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'أدخل رقم الكرت أو امسح QR',
        descriptionAr: 'اكتب الرقم في خانة الكرت أو اضغط زر الكاميرا للمسح السريع.',
      },
      {
        number: 2,
        titleAr: 'حدد السرعة المناسبة',
        descriptionAr: 'اختر سرعة التصفح من الأزرار أسفل حقل الكرت.',
      },
      {
        number: 3,
        titleAr: 'اضغط «تسجيل الدخول»',
        descriptionAr: 'يتم تفعيل الإنترنت فوراً وتنتقل الشاشة لعداد الرصيد.',
      },
    ],
  },
  {
    id: 'analytics',
    chapterNumber: '02',
    categoryAr: 'الرصيد والإعدادات',
    screenBadgeAr: 'لوحة الرصيد + تبويب الإعدادات',
    titleAr: 'كيف تتابع رصيدك وتوفر بياناتك؟',
    subtitleAr:
      'شاهد المتبقي من الجيجابايت والوقت مباشرة، واضبط التنبيهات من تبويب «الإعدادات».',
    proTipAr:
      'افتح «استهلاك التطبيقات» لتعرف فوراً أي تطبيق يسحب رصيدك في الخلفية.',
    hotspots: [
      {
        id: 'analytics-balance',
        number: 1,
        arrowLabelAr: 'رصيدك ووقتك المتبقي',
        titleAr: 'شريط الرصيد والوقت الحي',
        detailAr:
          'يعرض لك المتبقي من الجيجابايت والوقت المتبقي للكرت بشكل واضح ومباشر.',
      },
      {
        id: 'analytics-apps',
        number: 2,
        arrowLabelAr: 'استهلاك كل تطبيق',
        titleAr: 'استهلاك التطبيقات والتقارير',
        detailAr:
          'من تبويب «الإعدادات» افتح استهلاك التطبيقات وتقارير الكروت المستخدمة.',
      },
      {
        id: 'analytics-alerts',
        number: 3,
        arrowLabelAr: 'تنبيه قبل نفاد الكرت',
        titleAr: 'التنبيهات المتخصصة',
        detailAr:
          'فعّل تنبيه قرب انتهاء الرصيد أو الوقت ليخبرك التطبيق قبل انقطاع الإنترنت.',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'راقب الرصيد من الشاشة الرئيسية',
        descriptionAr: 'المتبقي من الجيجابايت والوقت يظهر لك تلقائياً بعد الدخول.',
      },
      {
        number: 2,
        titleAr: 'افتح «الإعدادات» أسفل الشاشة',
        descriptionAr: 'ستجد «استهلاك التطبيقات» و«تقارير الاستهلاك والكروت».',
      },
      {
        number: 3,
        titleAr: 'فعّل «التنبيهات المتخصصة»',
        descriptionAr: 'اختر نسبة التنبيه المناسبة ليصلك إشعار قبل انتهاء كرتك.',
      },
    ],
  },
  {
    id: 'rewards',
    chapterNumber: '03',
    categoryAr: 'الألعاب والهدايا',
    screenBadgeAr: 'تبويب الألعاب + صندوق الهدايا',
    titleAr: 'كيف تربح كروت مجانية وتستخدمها؟',
    subtitleAr:
      'افتح تبويب «الألعاب» واكشط بطاقة نيترو، وكل جائزة تفوز بها تُحفظ في «صندوق الهدايا».',
    proTipAr:
      'من «حسابي ← صندوق الهدايا» يمكنك نسخ كود الجائزة أو الدخول به بضغطة واحدة.',
    hotspots: [
      {
        id: 'rewards-attempts',
        number: 1,
        arrowLabelAr: 'رصيد نقاط نيترو المتاحة',
        titleAr: 'رصيد نقاط نيترو',
        detailAr:
          'يظهر أعلى شاشة الألعاب رصيد نقاط نيترو المتوفر لك والذي يزيد عبر توقعات المباريات والكروت والإعلانات.',
      },
      {
        id: 'rewards-card',
        number: 2,
        arrowLabelAr: 'امسح هنا بإصبعك',
        titleAr: 'بطاقة نيترو للكشط',
        detailAr:
          'حرّك إصبعك فوق البطاقة الذهبية لتظهر هديتك الفورية وتُسجَّل تلقائياً في حسابك.',
      },
      {
        id: 'rewards-giftbox',
        number: 3,
        arrowLabelAr: 'جوائزك محفوظة هنا',
        titleAr: 'صندوق الهدايا داخل حسابي',
        detailAr:
          'افتح زر «حسابي» بالأعلى ثم «صندوق الهدايا» لاستخدام أي كود ربحته في أي وقت.',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'اضغط تبويب «الألعاب» بالأسفل',
        descriptionAr: 'تأكد من وجود نقطة نيترو متاحة في عداد نقاط نيترو أعلى الصفحة.',
      },
      {
        number: 2,
        titleAr: 'اكشط البطاقة بإصبعك',
        descriptionAr: 'امسح الغطاء الذهبي لتنكشف هديتك وتُحفظ مباشرة في حسابك.',
      },
      {
        number: 3,
        titleAr: 'افتح «صندوق الهدايا» في حسابي',
        descriptionAr: 'انسخ كود الجائزة أو اضغط استخدامه لتشغيل الإنترنت فوراً.',
      },
    ],
  },
  {
    id: 'network',
    chapterNumber: '04',
    categoryAr: 'القائمة والمزيد',
    screenBadgeAr: 'القائمة المنسدلة (☰) + تبويب المزيد',
    titleAr: 'أسعار الكروت، أماكن البيع والبث المباشر',
    subtitleAr:
      'افتح القائمة (☰) للأسعار ونقاط البيع، وتبويب «المزيد» للبث المباشر والاستراحة.',
    proTipAr:
      'داخل «أماكن البيع» يمكنك البحث عن أقرب بقالة ونسخ اسمها بنقرة واحدة.',
    hotspots: [
      {
        id: 'network-drawer',
        number: 1,
        arrowLabelAr: 'الأسعار ونقاط البيع',
        titleAr: 'القائمة المنسدلة (معرض القائمة)',
        detailAr:
          'اضغط أيقونة القائمة (☰) بالأعلى لتصفح «أسعار الكروت» و«أماكن البيع» و«الشبكة والتواصل».',
      },
      {
        id: 'network-more',
        number: 2,
        arrowLabelAr: 'المباريات والاستراحة',
        titleAr: 'تبويب «المزيد» للترفيه المحلي',
        detailAr:
          'يحتوي على زر «البث المباشر» للمباريات والقنوات وزر «الاستراحة» المحلية السريعة.',
      },
      {
        id: 'network-tabs',
        number: 3,
        arrowLabelAr: 'شريط التنقل السفلي',
        titleAr: 'الأقسام الأربعة بالأسفل',
        detailAr:
          'تنقّل بسهولة بيد واحدة بين: الرئيسية، الألعاب، المزيد، والإعدادات.',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'اضغط القائمة (☰) أعلى اليسار',
        descriptionAr: 'تظهر لك أسعار الكروت ونقاط البيع وبيانات التواصل مع الشبكة.',
      },
      {
        number: 2,
        titleAr: 'مرّر بين البطاقات أو ابحث بالاسم',
        descriptionAr: 'اسحب يميناً ويساراً للتبديل بين الأسعار وأماكن البيع.',
      },
      {
        number: 3,
        titleAr: 'افتح تبويب «المزيد» بالأسفل',
        descriptionAr: 'ادخل إلى البث المباشر أو الاستراحة المحلية بضغطة واحدة.',
      },
    ],
  },
  {
    id: 'support',
    chapterNumber: '05',
    categoryAr: 'حسابي والدعم',
    screenBadgeAr: 'الشريط العلوي + زر الدعم العائم',
    titleAr: 'حسابك، الدعم المباشر، وإعادة الشرح',
    subtitleAr:
      'تحكّم بحسابك من الأعلى، راسل الدعم عبر الزر العائم، وأعد فتح الشرح من «تعليمات».',
    proTipAr:
      'يمكنك سحب زر الدعم الفني العائم لأي طرف بالشاشة حتى لا يعيق قراءتك.',
    hotspots: [
      {
        id: 'support-profile',
        number: 1,
        arrowLabelAr: 'تعديل بيانات حسابك',
        titleAr: 'الشريط العلوي (حسابي)',
        detailAr:
          'اضغط «حسابي» بالأعلى لتغيير اسمك وصورتك وكلمة مرورك، ويمكنك تبديل الوضع الليلي من قسم «الإعدادات».',
      },
      {
        id: 'support-chat',
        number: 2,
        arrowLabelAr: 'راسل الإدارة مباشرة',
        titleAr: 'زر الدعم الفني العائم',
        detailAr:
          'اضغط زر المحادثة العائم للتواصل الفوري والخاص مع إدارة الشبكة MT في أي وقت.',
      },
      {
        id: 'support-guide',
        number: 3,
        arrowLabelAr: 'لإعادة مشاهدة الشرح',
        titleAr: 'زر «تعليمات» بالقائمة المنسدلة',
        detailAr:
          'كلما أردت الرجوع لهذا الشرح، افتح القائمة (☰) بالأعلى واضغط زر «تعليمات».',
      },
    ],
    steps: [
      {
        number: 1,
        titleAr: 'اضغط «حسابي» في الشريط العلوي',
        descriptionAr: 'لتعديل بياناتك وصورتك وفتح صندوق الهدايا أو تسجيل الخروج.',
      },
      {
        number: 2,
        titleAr: 'اضغط زر الدعم العائم للمساعدة',
        descriptionAr: 'اسحبه للمكان المريح لك واضغط عليه لبدء محادثة مباشرة مع الإدارة.',
      },
      {
        number: 3,
        titleAr: 'ارجع للشرح من زر «تعليمات»',
        descriptionAr: 'ستجده دائماً في أعلى القائمة المنسدلة (☰) لمشاهدته مجدداً.',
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
