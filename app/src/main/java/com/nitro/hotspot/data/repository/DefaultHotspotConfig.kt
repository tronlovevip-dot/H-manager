package com.nitro.hotspot.data.repository

import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.model.NitroAppIconType
import com.nitro.hotspot.data.model.NitroAppItem
import com.nitro.hotspot.data.model.PackageItem
import com.nitro.hotspot.data.model.SimulatedSession
import com.nitro.hotspot.data.model.SpeedOption

object DefaultHotspotConfig {

    val config: HotspotConfig = HotspotConfig(
        siteName = "NITRO",
        networkBannerTitle = "شــبــكــة نــيــتــرو",
        welcomeMessage = "تم اضافة تطبيق ضخم , يحتوي ع استراحة متكاملة . بث لقنوات الرياضة , مسلسلات عربية و غربية و المزيد , أفلام بجميع انواعها , أنميات , و يتم التحديث فوريا .. ( ملحوظة : مشاهدتك للأستراحة يحتسب من رصيدك ) . لتحميل التطبيق يرجئ تسجيل الدخول ومن ثم الرجوع لصفحة الشبكة عبر الرابط التالي : 10.0.0.1 و الضغط ع ايقونة تحميل التطبيقات و اختيار نيترو ميديا.",
        welcomeMessageVisible = false,
        textSlider = "نيترو نت هي شبكة إنترنت متطورة تقدم خدمات الإنترنت عالي السرعة للمستخدمين. نحن نسعى لتوفير أفضل تجربة إنترنت بأسعار مناسبة وخدمة عملاء متميزة.",
        speedOptions = listOf(
            SpeedOption(
                value = "",
                name = "خاص بالأدارة/Manager",
                isDefault = false,
                visible = true
            ),
            SpeedOption(
                value = "1M/1M",
                name = "اقتصادي/Eco Speed/512k-M1",
                isDefault = false,
                visible = true
            ),
            SpeedOption(
                value = "1M/2M",
                name = "بطيئ/Slow Speed/1M-2M",
                isDefault = true,
                visible = true
            ),
            SpeedOption(
                value = "2M/4M",
                name = "متوسط/Normal Speed/2M-4M",
                isDefault = false,
                visible = true
            ),
            SpeedOption(
                value = "4M/8M",
                name = "عالي/High Speed/4M-8M",
                isDefault = false,
                visible = true
            ),
            SpeedOption(
                value = "0M/0M",
                name = "بلا حدود/Nitro Speed",
                isDefault = false,
                visible = true
            )
        ),
        imageCount = "0",
        imageVisible = false,
        sliderImages = emptyList(),
        packages = listOf(
            PackageItem(
                title = "باقة  ( 2 ) أيام",
                time = "7 ساعات",
                size = "700 ميجا",
                speed = "اختيارية",
                price = "200 ريال"
            ),
            PackageItem(
                title = "باقة  ( 4 ) أيام",
                time = "24 ساعة",
                size = "1 جيجا و 800 ميجا ",
                speed = "اختيارية",
                price = "500 ريال"
            ),
            PackageItem(
                title = "باقة ( 7 ) أيام",
                time = "168 ساعة",
                size = "3 جيجا و 700 ميجا",
                speed = "اختيارية",
                price = "1,000 ريال"
            ),
            PackageItem(
                title = "باقة ( 15 ) يوم",
                time = "360 ساعة",
                size = "9 جيجا",
                speed = "اختيارية",
                price = "2,500 ريال"
            ),
            PackageItem(
                title = "باقة ( 30 ) يوم",
                time = "720 ساعة",
                size = "37 جيجا",
                speed = "اختيارية",
                price = "10,000 ريال"
            )
        ),
        offers = "شكل جديد لكرت فئة 2,500 اشتريه الأن وأحصل علئ 700 ميجا اضافية بنفس الكرت.",
        salesPoints = listOf(
            "جميع البقالات المجاورة للشبكة",
            "الكسارة\t1 - بقالة عيسى",
            "الكسارة\t2 - بقالة ناجي",
            "الكسارة\t3 - بقالة عفيف",
            "الكسارة\t4 - بقالة ابو حذيفة",
            "الكسارة\t5 - بقالة بن سليم",
            "محطة البترول\t6 - بقالة نبض التداوي",
            "مستوصف الحياة\t7 - بقالة ابو علي",
            "أمام بانافع\t8 - بقالة اللواء الأخضر",
            "الكسارة\t9 - بقالة أحمد السوجري",
            "بانافع\t     10 - كشك المجيدي",
            "الجولف\t11 - بقالة أبو غالب",
            "بانافع\t     12 - بقالة الخير",
            "جوار الكريمي 13- بقالة الوكيل",
            "خلف البريد 14 - بقالة البريد",
            "الكسارة 15 - بقاله جلال",
            "الكسارة 16 - خالد السوجري",
            "المخطط 17- بقالة الذيب"
        ),
        notes = listOf(
            "يجب استخدام الخدمة للأغراض القانونية فقط",
            "ممنوع مشاركة بيانات الحساب مع الآخرين",
            "للمحافظة على الرصيد يجب ايقاف التحديثات التلقائية لجوجل بلاي",
            "محاولة استخدام برامج الاختراق يعرضك للملاحقة القانونية والحظر الكلي من الشبكة"
        ),
        entertainmentUrl = "http://10.0.0.1/app.html",
        liveBroadcastUrl = "http://20.20.20.20",
        whatsappNumber = "967782993045",
        phoneNumber = "+967778846682",
        smsErrorNumber = "+967778846682",
        loginEndpoint = "http://10.0.0.1/login",
        qrScannerUrl = "",
        tryCount = 10,
        blockTimeMinutes = 2,
        showPasswordField = false,
        developerName = "Eng.MT / م. محمد طه",
        developerArabicName = "م. محمد طه",
        apps = listOf(
            NitroAppItem(
                id = "5g-nitro",
                name = "⁵G NITRO",
                description = "تطبيق متطور لفتح صفحة تسجيل الدخول ورؤية حالة المستخدم بدقة، متابعة الرصيد المتبقي والوقت بتحليلات آنية وواجهة سحابية.",
                apkFile = "",
                icon = NitroAppIconType.SIGNAL
            ),
            NitroAppItem(
                id = "nitro-media",
                name = "نيترو ميديا",
                description = "انميات ومسلسلات وأفلام، مشاهدة المباريات والقنوات المشفرة بدون إعلانات. جودة 4K HDR، بث فوري، ومكتبة ضخمة من المحتوى الحصري.",
                apkFile = "",
                icon = NitroAppIconType.TV
            ),
            NitroAppItem(
                id = "nitro-vpn",
                name = "NITRO VPN",
                description = "تطبيق VPN فائق السرعة لتسريع ألعاب الأونلاين والتخلص من مشاكل البنج. تقنية توجيه ذكي، حماية كاملة واختراق الحظر.",
                apkFile = "",
                icon = NitroAppIconType.SHIELD
            )
        )
    )

    val initialSession: SimulatedSession = SimulatedSession()
}
