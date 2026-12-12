package com.nitro.hotspot.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.CardGiftcard
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.DataUsage
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Layers
import androidx.compose.material.icons.rounded.LiveTv
import androidx.compose.material.icons.rounded.LocalCafe
import androidx.compose.material.icons.rounded.LocationOn
import androidx.compose.material.icons.rounded.NotificationsActive
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.QrCodeScanner
import androidx.compose.material.icons.rounded.Router
import androidx.compose.material.icons.rounded.Sell
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.VerifiedUser
import androidx.compose.material.icons.rounded.Wifi
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.nitro.hotspot.data.model.HapticStyle
import com.nitro.hotspot.ui.theme.LocalNitroColors
import com.nitro.hotspot.utils.AndroidSystemBridge

private enum class OnboardingSlideKind {
    VOUCHER,
    ANALYTICS,
    REWARDS,
    NETWORK,
    SUPPORT
}

private data class OnboardingArrowCallout(
    val number: Int,
    val arrowLabelAr: String,
    val titleAr: String,
    val detailAr: String
)

private data class OnboardingGuideStep(
    val number: Int,
    val titleAr: String,
    val descriptionAr: String
)

private data class OnboardingGuideSlide(
    val kind: OnboardingSlideKind,
    val chapterNumber: String,
    val categoryAr: String,
    val screenBadgeAr: String,
    val titleAr: String,
    val subtitleAr: String,
    val icon: ImageVector,
    val proTipAr: String,
    val callouts: List<OnboardingArrowCallout>,
    val steps: List<OnboardingGuideStep>
)

private val nitroOnboardingSlides = listOf(
    OnboardingGuideSlide(
        kind = OnboardingSlideKind.VOUCHER,
        chapterNumber = "01",
        categoryAr = "دخول الكرت",
        screenBadgeAr = "الشاشة الرئيسية — إدخال الكرت",
        titleAr = "كيف تتصل بالإنترنت بالكرت؟",
        subtitleAr = "من الشاشة الرئيسية أدخل رقم الكرت أو امسحه بالكاميرا واضغط تسجيل الدخول.",
        icon = Icons.Rounded.QrCodeScanner,
        proTipAr = "فعّل «تذكّر الكرت» حتى لا تضطر لإعادة كتابة الرقم في كل مرة.",
        callouts = listOf(
            OnboardingArrowCallout(
                number = 1,
                arrowLabelAr = "اكتب الرقم أو امسح QR",
                titleAr = "حقل الكرت وزر ماسح QR",
                detailAr = "اكتب رقم كرت الإنترنت هنا، أو اضغط أيقونة الكاميرا لمسح رمز QR المطبوع على الكرت تلقائياً."
            ),
            OnboardingArrowCallout(
                number = 2,
                arrowLabelAr = "اختر سرعة التصفح",
                titleAr = "اختيار سرعة الاتصال",
                detailAr = "اختر السرعة التي تناسبك (اقتصادية لتوفير الرصيد أو عالية للتحميل والبث)."
            ),
            OnboardingArrowCallout(
                number = 3,
                arrowLabelAr = "اضغط هنا للاتصال",
                titleAr = "زر تسجيل الدخول",
                detailAr = "بعد الضغط سيتصل جهازك فوراً وتظهر لك لوحة الرصيد والوقت المتبقي."
            )
        ),
        steps = listOf(
            OnboardingGuideStep(1, "أدخل رقم الكرت أو امسح QR", "اكتب الرقم في خانة الكرت أو اضغط زر الكاميرا للمسح السريع."),
            OnboardingGuideStep(2, "حدد السرعة المناسبة", "اختر سرعة التصفح من الأزرار أسفل حقل الكرت."),
            OnboardingGuideStep(3, "اضغط «تسجيل الدخول»", "يتم تفعيل الإنترنت فوراً وتنتقل الشاشة لعداد الرصيد.")
        )
    ),
    OnboardingGuideSlide(
        kind = OnboardingSlideKind.ANALYTICS,
        chapterNumber = "02",
        categoryAr = "الرصيد والإعدادات",
        screenBadgeAr = "لوحة الرصيد + استهلاك التطبيقات",
        titleAr = "كيف تتابع رصيدك وتوفر بياناتك؟",
        subtitleAr = "شاهد المتبقي من الجيجابايت والوقت مباشرة، وراقب التطبيقات الأكثر استهلاكاً.",
        icon = Icons.Rounded.DataUsage,
        proTipAr = "افتح «التطبيقات» لتعرف فوراً أي تطبيق يسحب رصيدك في الخلفية.",
        callouts = listOf(
            OnboardingArrowCallout(
                number = 1,
                arrowLabelAr = "رصيدك ووقتك المتبقي",
                titleAr = "شريط الرصيد والوقت الحي",
                detailAr = "يعرض لك المتبقي من الجيجابايت والوقت المتبقي للكرت بشكل واضح ومباشر."
            ),
            OnboardingArrowCallout(
                number = 2,
                arrowLabelAr = "استهلاك كل تطبيق",
                titleAr = "استهلاك التطبيقات والتقارير",
                detailAr = "افتح تبويب «التطبيقات» أو «تحليلات الاستهلاك» لمعرفة استهلاك كل تطبيق وكروتك السابقة."
            ),
            OnboardingArrowCallout(
                number = 3,
                arrowLabelAr = "تنبيه قبل نفاد الكرت",
                titleAr = "التنبيهات المتخصصة",
                detailAr = "فعّل تنبيه قرب انتهاء الرصيد أو الوقت ليخبرك التطبيق قبل انقطاع الإنترنت."
            )
        ),
        steps = listOf(
            OnboardingGuideStep(1, "راقب الرصيد من الشاشة الرئيسية", "المتبقي من الجيجابايت والوقت يظهر لك تلقائياً بعد الدخول."),
            OnboardingGuideStep(2, "افتح «التطبيقات» أسفل الشاشة", "تعرّف على التطبيقات الأكثر سحباً للإنترنت وأوقف تحديثات الخلفية."),
            OnboardingGuideStep(3, "فعّل التنبيهات الذكية", "اختر نسبة التنبيه المناسبة ليصلك إشعار قبل انتهاء كرتك.")
        )
    ),
    OnboardingGuideSlide(
        kind = OnboardingSlideKind.REWARDS,
        chapterNumber = "03",
        categoryAr = "الألعاب والهدايا",
        screenBadgeAr = "بطائق نيترو + صندوق الهدايا",
        titleAr = "كيف تربح كروت مجانية وتستخدمها؟",
        subtitleAr = "افتح تبويب «بطائق نيترو» واكشط البطاقة، وكل جائزة تفوز بها تُحفظ في «صندوق الهدايا».",
        icon = Icons.Rounded.CardGiftcard,
        proTipAr = "من «حسابي ← صندوق الهدايا» يمكنك نسخ كود الجائزة أو استخدامه بضغطة واحدة.",
        callouts = listOf(
            OnboardingArrowCallout(
                number = 1,
                arrowLabelAr = "عدد محاولاتك المتاحة",
                titleAr = "رصيد المحاولات المجانية",
                detailAr = "يظهر أعلى شاشة الألعاب عدد المحاولات المتوفرة لك والتي تزيد مع استخدامك للكروت."
            ),
            OnboardingArrowCallout(
                number = 2,
                arrowLabelAr = "امسح هنا بإصبعك",
                titleAr = "بطاقة نيترو للكشط",
                detailAr = "حرّك إصبعك فوق البطاقة الذهبية لتظهر هديتك الفورية وتُسجَّل تلقائياً في حسابك."
            ),
            OnboardingArrowCallout(
                number = 3,
                arrowLabelAr = "جوائزك محفوظة هنا",
                titleAr = "صندوق الهدايا داخل حسابي",
                detailAr = "افتح تبويب «حسابي» ثم «صندوق الهدايا» لاستخدام أي كود ربحته في أي وقت."
            )
        ),
        steps = listOf(
            OnboardingGuideStep(1, "اضغط «بطائق نيترو» بالأسفل", "تأكد من وجود محاولة متاحة في عداد المحاولات أعلى الصفحة."),
            OnboardingGuideStep(2, "اكشط البطاقة بإصبعك", "امسح الغطاء الذهبي لتنكشف هديتك وتُحفظ مباشرة في حسابك."),
            OnboardingGuideStep(3, "افتح «صندوق الهدايا» في حسابي", "انسخ كود الجائزة أو استخدمه لتشغيل الإنترنت فوراً.")
        )
    ),
    OnboardingGuideSlide(
        kind = OnboardingSlideKind.NETWORK,
        chapterNumber = "04",
        categoryAr = "الباقات والترفيه",
        screenBadgeAr = "أسعار الكروت + نقاط البيع + البث",
        titleAr = "أسعار الكروت، أماكن البيع والبث المباشر",
        subtitleAr = "تصفح أسعار الباقات ونقاط البيع من الشاشة الرئيسية، واستمتع بالبث المباشر والاستراحة.",
        icon = Icons.Rounded.Router,
        proTipAr = "يمكنك الوصول السريع لتطبيقات الشبكة وتحليلات الاستهلاك من القائمة المنسدلة بالأعلى.",
        callouts = listOf(
            OnboardingArrowCallout(
                number = 1,
                arrowLabelAr = "الأسعار ونقاط البيع",
                titleAr = "أزرار الباقات وأماكن البيع",
                detailAr = "اضغط «أسعار الكروت» أو «أماكن البيع» للاطلاع على الفئات المتاحة وأقرب نقطة بيع معتمدة."
            ),
            OnboardingArrowCallout(
                number = 2,
                arrowLabelAr = "المباريات والاستراحة",
                titleAr = "البث المباشر والاستراحة المحلية",
                detailAr = "شاهد القنوات الرياضية والمكتبة المحلية بسرعة الشبكة الداخلية العالية."
            ),
            OnboardingArrowCallout(
                number = 3,
                arrowLabelAr = "شريط التنقل السفلي",
                titleAr = "التنقل السريع بين الأقسام",
                detailAr = "تنقّل بيد واحدة بين: الرئيسية، التطبيقات، بطائق نيترو، الدعم، وحسابي."
            )
        ),
        steps = listOf(
            OnboardingGuideStep(1, "تصفح أسعار الكروت وأماكن البيع", "ستجد جميع الباقات والسرعات ونقاط البيع المحدثة مباشرة."),
            OnboardingGuideStep(2, "افتح البث المباشر أو الاستراحة", "استمتع بالمحتوى الترفيهي المحلي من داخل الشبكة."),
            OnboardingGuideStep(3, "تنقّل عبر الشريط السفلي", "كل أقسام التطبيق أمامك بضغطة واحدة في أسفل الشاشة.")
        )
    ),
    OnboardingGuideSlide(
        kind = OnboardingSlideKind.SUPPORT,
        chapterNumber = "05",
        categoryAr = "حسابي والدعم",
        screenBadgeAr = "القائمة المنسدلة + الدعم المباشر",
        titleAr = "حسابك، الدعم المباشر، وإعادة الشرح",
        subtitleAr = "تواصل فوراً مع الإدارة عبر الدعم، وأعد مشاهدة هذا الشرح في أي وقت من «تعليمات».",
        icon = Icons.Rounded.VerifiedUser,
        proTipAr = "افتح القائمة المنسدلة بالأعلى واختر «تعليمات» كلما أردت مراجعة الشرح مرة أخرى.",
        callouts = listOf(
            OnboardingArrowCallout(
                number = 1,
                arrowLabelAr = "القائمة والمظهر الليلي",
                titleAr = "الشريط العلوي والقائمة المنسدلة",
                detailAr = "بدّل بين الوضع الليلي والنهاري بالأعلى وافتح القائمة المنسدلة للوصول السريع."
            ),
            OnboardingArrowCallout(
                number = 2,
                arrowLabelAr = "راسل الإدارة مباشرة",
                titleAr = "محادثة الدعم الفني المباشرة",
                detailAr = "افتح تبويب «الدعم» للتواصل الفوري والخاص مع إدارة الشبكة MT."
            ),
            OnboardingArrowCallout(
                number = 3,
                arrowLabelAr = "لإعادة مشاهدة الشرح",
                titleAr = "زر «تعليمات» بالقائمة المنسدلة",
                detailAr = "اضغط أيقونة القائمة المنسدلة بالأعلى ثم اختر «تعليمات» لفتح هذا الدليل دائماً."
            )
        ),
        steps = listOf(
            OnboardingGuideStep(1, "افتح «حسابي» لتعديل بياناتك", "غيّر اسمك أو صورتك أو كلمة مرورك بأمان تام."),
            OnboardingGuideStep(2, "اضغط «الدعم» لمراسلة الإدارة", "فريق إدارة الشبكة MT جاهز للرد المباشر داخل المحادثة."),
            OnboardingGuideStep(3, "ارجع للشرح من زر «تعليمات»", "موجود دائماً في أول خيار داخل القائمة المنسدلة بالأعلى.")
        )
    )
)

@Composable
fun NitroOnboardingGuideDialog(
    isFirstTimeWelcome: Boolean,
    userName: String = "",
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val colors = LocalNitroColors.current
    var slideIndex by remember { mutableIntStateOf(0) }
    var activeCalloutIndex by remember(slideIndex) { mutableIntStateOf(0) }
    val bodyScroll = rememberScrollState()

    LaunchedEffect(slideIndex) {
        bodyScroll.scrollTo(0)
    }

    val slide = nitroOnboardingSlides[slideIndex.coerceIn(0, nitroOnboardingSlides.lastIndex)]
    val activeCallout = slide.callouts[activeCalloutIndex.coerceIn(0, slide.callouts.lastIndex)]
    val isFirst = slideIndex == 0
    val isLast = slideIndex == nitroOnboardingSlides.lastIndex
    val cleanName = userName.trim()

    val surfaceBg = if (colors.isDark) Color(0xFF090D1A) else Color(0xFFFFFFFF)
    val panelBg = if (colors.isDark) Color(0xFF0E1426) else Color(0xFFF8FAFC)
    val borderColor = if (colors.isDark) Color(0x22FFFFFF) else Color(0x1F0F172A)

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            dismissOnBackPress = true,
            dismissOnClickOutside = true
        )
    ) {
        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
            Surface(
                shape = RoundedCornerShape(26.dp),
                color = surfaceBg,
                border = BorderStroke(1.dp, borderColor),
                shadowElevation = 24.dp,
                modifier = Modifier
                    .fillMaxWidth(0.95f)
                    .padding(vertical = 16.dp)
            ) {
                Column(modifier = Modifier.fillMaxWidth()) {
                    // Header Bar
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(panelBg)
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.cyan.copy(alpha = 0.14f),
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.35f)),
                            modifier = Modifier.size(38.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Rounded.Info,
                                    contentDescription = null,
                                    tint = colors.cyan,
                                    modifier = Modifier.size(19.dp)
                                )
                            }
                        }

                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = if (isFirstTimeWelcome) {
                                    if (cleanName.isNotEmpty()) {
                                        "أهلاً بك يا $cleanName في NITRO 5G-NET"
                                    } else {
                                        "أهلاً بك في تطبيق NITRO 5G-NET"
                                    }
                                } else {
                                    "دليل استخدام تطبيق NITRO 5G-NET"
                                },
                                color = colors.textPrimary,
                                fontSize = 13.5.sp,
                                lineHeight = 19.sp,
                                fontWeight = FontWeight.Black,
                                maxLines = 2
                            )
                            Text(
                                text = "شرح عملي بالأسهم من داخل التطبيق · ${slideIndex + 1} / ${nitroOnboardingSlides.size}",
                                color = colors.textMuted,
                                fontSize = 11.sp,
                                lineHeight = 16.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 2
                            )
                        }

                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (colors.isDark) Color.White.copy(alpha = 0.06f) else Color(0xFFE2E8F0),
                            modifier = Modifier
                                .defaultMinSize(minWidth = 38.dp, minHeight = 38.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    onDismiss()
                                }
                        ) {
                            Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(8.dp)) {
                                Icon(
                                    imageVector = Icons.Rounded.Close,
                                    contentDescription = "إغلاق",
                                    tint = colors.textPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                    }

                    HorizontalDivider(color = borderColor)

                    // Chapter Switcher Strip
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState())
                            .padding(horizontal = 12.dp, vertical = 9.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        nitroOnboardingSlides.forEachIndexed { idx, item ->
                            val selected = idx == slideIndex
                            val chipBg = if (selected) {
                                if (colors.isDark) colors.cyan else Color(0xFF0F172A)
                            } else {
                                if (colors.isDark) Color.White.copy(alpha = 0.05f) else Color(0xFFF1F5F9)
                            }
                            val chipText = if (selected) {
                                if (colors.isDark) Color(0xFF04101A) else Color.White
                            } else {
                                colors.textMuted
                            }
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = chipBg,
                                modifier = Modifier
                                    .defaultMinSize(minHeight = 36.dp)
                                    .clip(RoundedCornerShape(12.dp))
                                    .clickable {
                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                        slideIndex = idx
                                    }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                                ) {
                                    Text(
                                        text = item.chapterNumber,
                                        color = chipText.copy(alpha = 0.85f),
                                        fontSize = 10.5.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Black
                                    )
                                    Icon(
                                        imageVector = item.icon,
                                        contentDescription = null,
                                        tint = chipText,
                                        modifier = Modifier.size(14.dp)
                                    )
                                    Text(
                                        text = item.categoryAr,
                                        color = chipText,
                                        fontSize = 11.5.sp,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1
                                    )
                                }
                            }
                        }
                    }

                    HorizontalDivider(color = borderColor)

                    // Scrollable Content Body
                    Column(
                        modifier = Modifier
                            .weight(1f, fill = false)
                            .verticalScroll(bodyScroll)
                            .padding(14.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        // Screen Badge + Hint
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = slide.screenBadgeAr,
                                color = colors.textPrimary,
                                fontSize = 11.5.sp,
                                fontWeight = FontWeight.ExtraBold
                            )
                            Text(
                                text = "اضغط السهم (1–3)",
                                color = colors.textMuted,
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }

                        // Real Annotated In-App Screen Replica + Directional Arrows
                        AnnotatedAppScreenPreviewCard(
                            slide = slide,
                            activeIndex = activeCalloutIndex,
                            onSelect = { idx ->
                                AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                activeCalloutIndex = idx
                            }
                        )

                        // Active Callout Detail Card
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = panelBg,
                            border = BorderStroke(1.dp, colors.cyan.copy(alpha = 0.38f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = colors.cyan,
                                            modifier = Modifier.size(24.dp)
                                        ) {
                                            Box(contentAlignment = Alignment.Center) {
                                                Text(
                                                    text = "${activeCallout.number}",
                                                    color = Color(0xFF04101A),
                                                    fontSize = 11.sp,
                                                    fontFamily = FontFamily.Monospace,
                                                    fontWeight = FontWeight.Black
                                                )
                                            }
                                        }
                                        Text(
                                            text = activeCallout.titleAr,
                                            color = colors.textPrimary,
                                            fontSize = 12.5.sp,
                                            lineHeight = 18.sp,
                                            fontWeight = FontWeight.Black,
                                            maxLines = 2
                                        )
                                    }

                                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        slide.callouts.forEachIndexed { idx, spot ->
                                            val sel = idx == activeCalloutIndex
                                            Surface(
                                                shape = RoundedCornerShape(7.dp),
                                                color = if (sel) colors.cyan else borderColor,
                                                modifier = Modifier
                                                    .size(26.dp)
                                                    .clip(RoundedCornerShape(7.dp))
                                                    .clickable {
                                                        AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                                        activeCalloutIndex = idx
                                                    }
                                            ) {
                                                Box(contentAlignment = Alignment.Center) {
                                                    Text(
                                                        text = "${spot.number}",
                                                        color = if (sel) Color(0xFF04101A) else colors.textPrimary,
                                                        fontSize = 11.sp,
                                                        fontFamily = FontFamily.Monospace,
                                                        fontWeight = FontWeight.Bold
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }

                                Text(
                                    text = activeCallout.detailAr,
                                    color = colors.textMuted,
                                    fontSize = 12.sp,
                                    lineHeight = 18.sp
                                )
                            }
                        }

                        // Chapter Title & Subtitle
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = slide.titleAr,
                                color = colors.textPrimary,
                                fontSize = 15.5.sp,
                                lineHeight = 22.sp,
                                fontWeight = FontWeight.Black
                            )
                            Text(
                                text = slide.subtitleAr,
                                color = colors.textMuted,
                                fontSize = 12.sp,
                                lineHeight = 18.sp
                            )
                        }

                        // Simplified Steps
                        Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                            Text(
                                text = "الخطوات ببساطة",
                                color = colors.textPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.ExtraBold
                            )
                            slide.steps.forEachIndexed { idx, step ->
                                val highlighted = idx == activeCalloutIndex
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = if (highlighted) colors.cyan.copy(alpha = 0.10f) else Color.Transparent,
                                    border = BorderStroke(
                                        1.dp,
                                        if (highlighted) colors.cyan.copy(alpha = 0.42f) else borderColor
                                    ),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(14.dp))
                                        .clickable {
                                            AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                            activeCalloutIndex = idx
                                        }
                                ) {
                                    Row(
                                        modifier = Modifier.padding(10.dp),
                                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                                        verticalAlignment = Alignment.Top
                                    ) {
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = if (highlighted) colors.cyan else borderColor,
                                            modifier = Modifier.size(24.dp)
                                        ) {
                                            Box(contentAlignment = Alignment.Center) {
                                                Text(
                                                    text = "${step.number}",
                                                    color = if (highlighted) Color(0xFF04101A) else colors.textPrimary,
                                                    fontSize = 11.sp,
                                                    fontFamily = FontFamily.Monospace,
                                                    fontWeight = FontWeight.Black
                                                )
                                            }
                                        }
                                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                            Text(
                                                text = step.titleAr,
                                                color = colors.textPrimary,
                                                fontSize = 12.5.sp,
                                                fontWeight = FontWeight.ExtraBold
                                            )
                                            Text(
                                                text = step.descriptionAr,
                                                color = colors.textMuted,
                                                fontSize = 11.5.sp,
                                                lineHeight = 17.sp
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        // Quick Tip Box
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = colors.gold.copy(alpha = 0.10f),
                            border = BorderStroke(1.dp, colors.gold.copy(alpha = 0.35f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.Top
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.AutoAwesome,
                                    contentDescription = null,
                                    tint = colors.gold,
                                    modifier = Modifier
                                        .padding(top = 2.dp)
                                        .size(16.dp)
                                )
                                Text(
                                    text = "معلومة سريعة: ${slide.proTipAr}",
                                    color = colors.textPrimary,
                                    fontSize = 11.5.sp,
                                    lineHeight = 17.sp
                                )
                            }
                        }
                    }

                    HorizontalDivider(color = borderColor)

                    // Bottom Ergonomic Navigation Bar
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(surfaceBg)
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = Color.Transparent,
                            border = BorderStroke(
                                1.dp,
                                if (isFirst) borderColor.copy(alpha = 0.45f) else borderColor
                            ),
                            modifier = Modifier
                                .defaultMinSize(minHeight = 44.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable(enabled = !isFirst) {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    slideIndex = (slideIndex - 1).coerceAtLeast(0)
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Rounded.ChevronRight,
                                    contentDescription = null,
                                    tint = if (isFirst) colors.textMuted.copy(alpha = 0.45f) else colors.textPrimary,
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    text = "السابق",
                                    color = if (isFirst) colors.textMuted.copy(alpha = 0.45f) else colors.textPrimary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            nitroOnboardingSlides.forEachIndexed { idx, _ ->
                                val active = idx == slideIndex
                                Box(
                                    modifier = Modifier
                                        .height(6.dp)
                                        .width(if (active) 20.dp else 7.dp)
                                        .clip(CircleShape)
                                        .background(
                                            if (active) colors.cyan
                                            else if (idx < slideIndex) colors.cyan.copy(alpha = 0.45f)
                                            else borderColor
                                        )
                                )
                            }
                        }

                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (colors.isDark) colors.cyan else Color(0xFF0F172A),
                            modifier = Modifier
                                .defaultMinSize(minHeight = 44.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .clickable {
                                    AndroidSystemBridge.triggerHaptic(context, HapticStyle.LIGHT)
                                    if (isLast) {
                                        onDismiss()
                                    } else {
                                        slideIndex = (slideIndex + 1).coerceAtMost(nitroOnboardingSlides.lastIndex)
                                    }
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                if (isLast) {
                                    Icon(
                                        imageVector = Icons.Rounded.Check,
                                        contentDescription = null,
                                        tint = if (colors.isDark) Color(0xFF04101A) else Color.White,
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                                Text(
                                    text = if (isLast) {
                                        if (isFirstTimeWelcome) "ابدأ الاستخدام" else "تم الفهم"
                                    } else {
                                        "التالي"
                                    },
                                    color = if (colors.isDark) Color(0xFF04101A) else Color.White,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Black
                                )
                                if (!isLast) {
                                    Icon(
                                        imageVector = Icons.Rounded.ChevronLeft,
                                        contentDescription = null,
                                        tint = if (colors.isDark) Color(0xFF04101A) else Color.White,
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AnnotatedAppScreenPreviewCard(
    slide: OnboardingGuideSlide,
    activeIndex: Int,
    onSelect: (Int) -> Unit
) {
    val activeAccent = Color(0xFF38BDF8)

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = Color(0xFF070C1A),
            border = BorderStroke(1.dp, Color(0x28FFFFFF)),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(10.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                // Left: 3 Numbered Callout Chips
                Column(
                    modifier = Modifier.weight(0.36f),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    slide.callouts.forEachIndexed { idx, callout ->
                        val isActive = idx == activeIndex
                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                            Surface(
                                shape = RoundedCornerShape(11.dp),
                                color = if (isActive) activeAccent else Color(0xFF11192E),
                                border = BorderStroke(
                                    width = if (isActive) 1.5.dp else 1.dp,
                                    color = if (isActive) Color.White else Color(0x26FFFFFF)
                                ),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(11.dp))
                                    .clickable { onSelect(idx) }
                            ) {
                                Row(
                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                                ) {
                                    Surface(
                                        shape = RoundedCornerShape(6.dp),
                                        color = if (isActive) Color(0xFF04101A) else Color(0x1EFFFFFF),
                                        modifier = Modifier.size(18.dp)
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Text(
                                                text = "${callout.number}",
                                                color = activeAccent,
                                                fontSize = 9.5.sp,
                                                fontFamily = FontFamily.Monospace,
                                                fontWeight = FontWeight.Black
                                            )
                                        }
                                    }
                                    Text(
                                        text = callout.arrowLabelAr,
                                        color = if (isActive) Color(0xFF04101A) else Color(0xFFE2E8F0),
                                        fontSize = 9.5.sp,
                                        lineHeight = 13.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        maxLines = 2
                                    )
                                }
                            }
                        }
                    }
                }

                // Center: Crisp Directional Pointer Arrows Canvas
                Canvas(
                    modifier = Modifier
                        .width(28.dp)
                        .height(175.dp)
                ) {
                    val yTargets = listOf(size.height * 0.20f, size.height * 0.52f, size.height * 0.84f)
                    yTargets.forEachIndexed { idx, y ->
                        val isActive = idx == activeIndex
                        val strokeColor = if (isActive) activeAccent else Color(0x6694A3B8)
                        val strokeWidth = if (isActive) 2.4.dp.toPx() else 1.3.dp.toPx()

                        val path = Path().apply {
                            moveTo(2f, y)
                            quadraticTo(size.width * 0.5f, y - 4f, size.width - 6f, y)
                        }
                        drawPath(
                            path = path,
                            color = strokeColor,
                            style = Stroke(width = strokeWidth, cap = StrokeCap.Round)
                        )
                        // Arrowhead
                        val tip = Offset(size.width - 2f, y)
                        drawLine(
                            color = strokeColor,
                            start = Offset(tip.x - 7f, tip.y - 4.5f),
                            end = tip,
                            strokeWidth = strokeWidth,
                            cap = StrokeCap.Round
                        )
                        drawLine(
                            color = strokeColor,
                            start = Offset(tip.x - 7f, tip.y + 4.5f),
                            end = tip,
                            strokeWidth = strokeWidth,
                            cap = StrokeCap.Round
                        )
                    }
                }

                // Right: Authentic NITRO 5G-NET App Screen Replica
                Box(modifier = Modifier.weight(0.64f)) {
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
                        Surface(
                            shape = RoundedCornerShape(18.dp),
                            color = Color(0xFF050812),
                            border = BorderStroke(1.dp, Color(0x2AFFFFFF)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.fillMaxWidth()) {
                                // Authentic Top Header Bar
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(Color(0xFF0B1122))
                                        .then(
                                            if (slide.kind == OnboardingSlideKind.SUPPORT && activeIndex == 0) {
                                                Modifier.border(1.5.dp, activeAccent, RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp))
                                            } else {
                                                Modifier
                                            }
                                        )
                                        .clickable(enabled = slide.kind == OnboardingSlideKind.SUPPORT) {
                                            onSelect(0)
                                        }
                                        .padding(horizontal = 8.dp, vertical = 6.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Rounded.Wifi,
                                            contentDescription = null,
                                            tint = activeAccent,
                                            modifier = Modifier.size(12.dp)
                                        )
                                        Text(
                                            text = "NITRO 5G",
                                            color = Color.White,
                                            fontSize = 8.5.sp,
                                            fontWeight = FontWeight.Black
                                        )
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Icon(
                                            imageVector = Icons.Rounded.DarkMode,
                                            contentDescription = null,
                                            tint = Color(0xFFFCD34D),
                                            modifier = Modifier.size(12.dp)
                                        )
                                        Icon(
                                            imageVector = Icons.Rounded.Layers,
                                            contentDescription = null,
                                            tint = activeAccent,
                                            modifier = Modifier.size(12.dp)
                                        )
                                    }
                                }

                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(8.dp),
                                    verticalArrangement = Arrangement.spacedBy(7.dp)
                                ) {
                                    when (slide.kind) {
                                        OnboardingSlideKind.VOUCHER -> {
                                            PreviewHighlightBox(
                                                active = activeIndex == 0,
                                                onClick = { onSelect(0) }
                                            ) {
                                                Row(
                                                    modifier = Modifier.fillMaxWidth(),
                                                    horizontalArrangement = Arrangement.SpaceBetween,
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Column {
                                                        Text("رقم الكرت", color = Color(0xFF94A3B8), fontSize = 8.sp)
                                                        Text("7712 8840", color = Color.White, fontSize = 10.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Black)
                                                    }
                                                    Surface(
                                                        shape = RoundedCornerShape(6.dp),
                                                        color = activeAccent.copy(alpha = 0.22f)
                                                    ) {
                                                        Row(
                                                            modifier = Modifier.padding(horizontal = 5.dp, vertical = 3.dp),
                                                            verticalAlignment = Alignment.CenterVertically,
                                                            horizontalArrangement = Arrangement.spacedBy(2.dp)
                                                        ) {
                                                            Icon(imageVector = Icons.Rounded.QrCodeScanner, contentDescription = null, tint = activeAccent, modifier = Modifier.size(10.dp))
                                                            Text("QR", color = activeAccent, fontSize = 8.sp, fontWeight = FontWeight.Black)
                                                        }
                                                    }
                                                }
                                            }

                                            PreviewHighlightBox(
                                                active = activeIndex == 1,
                                                onClick = { onSelect(1) }
                                            ) {
                                                Row(
                                                    modifier = Modifier.fillMaxWidth(),
                                                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                                                ) {
                                                    SpeedChipPreview("اقتصادية", false, Modifier.weight(1f))
                                                    SpeedChipPreview("سريعة 4M", true, Modifier.weight(1f))
                                                    SpeedChipPreview("مفتوحة", false, Modifier.weight(1f))
                                                }
                                            }

                                            PreviewHighlightBox(
                                                active = activeIndex == 2,
                                                fillColor = Color(0xFF0284C7),
                                                onClick = { onSelect(2) }
                                            ) {
                                                Row(
                                                    modifier = Modifier.fillMaxWidth(),
                                                    horizontalArrangement = Arrangement.Center,
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Icon(imageVector = Icons.Rounded.Fingerprint, contentDescription = null, tint = Color.White, modifier = Modifier.size(13.dp))
                                                    Spacer(Modifier.width(4.dp))
                                                    Text("تسجيل الدخول", color = Color.White, fontSize = 10.sp, fontWeight = FontWeight.Black)
                                                }
                                            }
                                        }

                                        OnboardingSlideKind.ANALYTICS -> {
                                            PreviewHighlightBox(active = activeIndex == 0, onClick = { onSelect(0) }) {
                                                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                                        Text("الرصيد المتبقي", color = activeAccent, fontSize = 8.5.sp, fontWeight = FontWeight.Bold)
                                                        Text("1.85 GB", color = Color.White, fontSize = 9.5.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Black)
                                                    }
                                                    Box(
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .height(5.dp)
                                                            .clip(CircleShape)
                                                            .background(Color(0x22FFFFFF))
                                                    ) {
                                                        Box(
                                                            modifier = Modifier
                                                                .fillMaxWidth(0.68f)
                                                                .height(5.dp)
                                                                .background(Brush.horizontalGradient(listOf(activeAccent, Color(0xFF34D399))))
                                                        )
                                                    }
                                                }
                                            }

                                            PreviewHighlightBox(active = activeIndex == 1, onClick = { onSelect(1) }) {
                                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                    Icon(imageVector = Icons.Rounded.DataUsage, contentDescription = null, tint = activeAccent, modifier = Modifier.size(14.dp))
                                                    Column {
                                                        Text("استهلاك التطبيقات والكروت", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Black)
                                                        Text("YouTube · WhatsApp", color = Color(0xFF94A3B8), fontSize = 7.5.sp)
                                                    }
                                                }
                                            }

                                            PreviewHighlightBox(active = activeIndex == 2, onClick = { onSelect(2) }) {
                                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                                    Icon(imageVector = Icons.Rounded.NotificationsActive, contentDescription = null, tint = Color(0xFFFCD34D), modifier = Modifier.size(14.dp))
                                                    Column {
                                                        Text("التنبيهات المتخصصة", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Black)
                                                        Text("تنبيه تلقائي عند 20%", color = Color(0xFF94A3B8), fontSize = 7.5.sp)
                                                    }
                                                }
                                            }
                                        }

                                        OnboardingSlideKind.REWARDS -> {
                                            PreviewHighlightBox(active = activeIndex == 0, onClick = { onSelect(0) }) {
                                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                                    Text("بطائق نيترو", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Black)
                                                    Text("المحاولات: 2", color = Color(0xFFFCD34D), fontSize = 9.sp, fontWeight = FontWeight.Black)
                                                }
                                            }

                                            PreviewHighlightBox(
                                                active = activeIndex == 1,
                                                fillColor = Color(0x29F59E0B),
                                                onClick = { onSelect(1) }
                                            ) {
                                                Column(
                                                    modifier = Modifier.fillMaxWidth(),
                                                    horizontalAlignment = Alignment.CenterHorizontally,
                                                    verticalArrangement = Arrangement.spacedBy(2.dp)
                                                ) {
                                                    Text("امسح الطبقة الذهبية هنا", color = Color(0xFFFDE68A), fontSize = 8.5.sp, fontWeight = FontWeight.Bold)
                                                    Text("مبروك! كرت 1GB مجاني", color = Color.White, fontSize = 9.5.sp, fontWeight = FontWeight.Black)
                                                }
                                            }

                                            PreviewHighlightBox(active = activeIndex == 2, onClick = { onSelect(2) }) {
                                                Row(
                                                    modifier = Modifier.fillMaxWidth(),
                                                    horizontalArrangement = Arrangement.SpaceBetween,
                                                    verticalAlignment = Alignment.CenterVertically
                                                ) {
                                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                                        Icon(imageVector = Icons.Rounded.CardGiftcard, contentDescription = null, tint = Color(0xFF34D399), modifier = Modifier.size(13.dp))
                                                        Column {
                                                            Text("صندوق الهدايا", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Black)
                                                            Text("5541-9021", color = Color(0xFF6EE7B7), fontSize = 8.sp, fontFamily = FontFamily.Monospace)
                                                        }
                                                    }
                                                    Icon(imageVector = Icons.Rounded.ContentCopy, contentDescription = null, tint = activeAccent, modifier = Modifier.size(12.dp))
                                                }
                                            }
                                        }

                                        OnboardingSlideKind.NETWORK -> {
                                            PreviewHighlightBox(active = activeIndex == 0, onClick = { onSelect(0) }) {
                                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                                                        Icon(imageVector = Icons.Rounded.Sell, contentDescription = null, tint = Color(0xFFC084FC), modifier = Modifier.size(11.dp))
                                                        Text("أسعار الكروت", color = Color.White, fontSize = 8.5.sp, fontWeight = FontWeight.Black)
                                                    }
                                                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                                                        Icon(imageVector = Icons.Rounded.LocationOn, contentDescription = null, tint = Color(0xFF60A5FA), modifier = Modifier.size(11.dp))
                                                        Text("أماكن البيع", color = Color.White, fontSize = 8.5.sp, fontWeight = FontWeight.Black)
                                                    }
                                                }
                                            }

                                            PreviewHighlightBox(active = activeIndex == 1, onClick = { onSelect(1) }) {
                                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                                                        Icon(imageVector = Icons.Rounded.LiveTv, contentDescription = null, tint = Color(0xFFFCA5A5), modifier = Modifier.size(11.dp))
                                                        Text("البث المباشر", color = Color.White, fontSize = 8.5.sp, fontWeight = FontWeight.Black)
                                                    }
                                                    Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                                                        Icon(imageVector = Icons.Rounded.LocalCafe, contentDescription = null, tint = Color(0xFFFCD34D), modifier = Modifier.size(11.dp))
                                                        Text("الاستراحة", color = Color.White, fontSize = 8.5.sp, fontWeight = FontWeight.Black)
                                                    }
                                                }
                                            }

                                            PreviewHighlightBox(active = activeIndex == 2, onClick = { onSelect(2) }) {
                                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                                                    Icon(imageVector = Icons.Rounded.Home, contentDescription = null, tint = activeAccent, modifier = Modifier.size(13.dp))
                                                    Icon(imageVector = Icons.Rounded.DataUsage, contentDescription = null, tint = Color(0xFF94A3B8), modifier = Modifier.size(13.dp))
                                                    Icon(imageVector = Icons.Rounded.CardGiftcard, contentDescription = null, tint = Color(0xFF94A3B8), modifier = Modifier.size(13.dp))
                                                    Icon(imageVector = Icons.Rounded.Settings, contentDescription = null, tint = Color(0xFF94A3B8), modifier = Modifier.size(13.dp))
                                                }
                                            }
                                        }

                                        OnboardingSlideKind.SUPPORT -> {
                                            PreviewHighlightBox(active = activeIndex == 0, onClick = { onSelect(0) }) {
                                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                                    Icon(imageVector = Icons.Rounded.Person, contentDescription = null, tint = Color(0xFFC4B5FD), modifier = Modifier.size(13.dp))
                                                    Text("حسابي · المظهر الليلي", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Black)
                                                }
                                            }

                                            PreviewHighlightBox(active = activeIndex == 1, onClick = { onSelect(1) }) {
                                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                                    Icon(imageVector = Icons.Rounded.Forum, contentDescription = null, tint = activeAccent, modifier = Modifier.size(13.dp))
                                                    Column {
                                                        Text("محادثة الدعم MT", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Black)
                                                        Text("تواصل مباشر وفوري", color = Color(0xFF94A3B8), fontSize = 7.5.sp)
                                                    }
                                                }
                                            }

                                            PreviewHighlightBox(
                                                active = activeIndex == 2,
                                                fillColor = activeAccent.copy(alpha = 0.16f),
                                                onClick = { onSelect(2) }
                                            ) {
                                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                                                    Icon(imageVector = Icons.Rounded.Info, contentDescription = null, tint = activeAccent, modifier = Modifier.size(13.dp))
                                                    Text("زر «تعليمات» بالقائمة", color = Color.White, fontSize = 9.sp, fontWeight = FontWeight.Black)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PreviewHighlightBox(
    active: Boolean,
    fillColor: Color = Color(0xFF0F172A),
    onClick: () -> Unit,
    content: @Composable () -> Unit
) {
    val activeAccent = Color(0xFF38BDF8)
    Surface(
        shape = RoundedCornerShape(10.dp),
        color = fillColor,
        border = BorderStroke(
            width = if (active) 1.6.dp else 1.dp,
            color = if (active) activeAccent else Color(0x1EFFFFFF)
        ),
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .clickable(onClick = onClick)
    ) {
        Box(modifier = Modifier.padding(horizontal = 8.dp, vertical = 7.dp)) {
            content()
        }
    }
}

@Composable
private fun SpeedChipPreview(label: String, selected: Boolean, modifier: Modifier = Modifier) {
    Surface(
        shape = RoundedCornerShape(6.dp),
        color = if (selected) Color(0x3838BDF8) else Color(0x12FFFFFF),
        border = BorderStroke(1.dp, if (selected) Color(0xFF38BDF8) else Color.Transparent),
        modifier = modifier
    ) {
        Box(
            modifier = Modifier.padding(vertical = 4.dp),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = label,
                color = if (selected) Color(0xFFE0F2FE) else Color(0xFF94A3B8),
                fontSize = 8.sp,
                fontWeight = if (selected) FontWeight.Black else FontWeight.SemiBold,
                maxLines = 1
            )
        }
    }
}
