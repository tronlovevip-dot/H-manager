package com.nitro.hotspot.data.repository

import android.content.Context
import android.content.SharedPreferences
import com.google.firebase.FirebaseApp
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.ListenerRegistration
import com.nitro.hotspot.R
import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.model.NitroAppIconType
import com.nitro.hotspot.data.model.NitroAppItem
import com.nitro.hotspot.data.model.PackageItem
import com.nitro.hotspot.data.model.SavedCard
import com.nitro.hotspot.data.model.SpeedOption
import com.nitro.hotspot.data.model.ThemeMode
import com.nitro.hotspot.utils.DropdownContentMath
import com.nitro.hotspot.utils.HotspotLogic
import com.nitro.hotspot.utils.UniformCardCredentials
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext
import okhttp3.FormBody
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

sealed interface HotspotLoginResult {
    data class Success(val isLiveRouterSession: Boolean) : HotspotLoginResult
    data class RouterRejected(val arabicMessage: String) : HotspotLoginResult
}

class HotspotRepository(context: Context) {

    private val appContext = context.applicationContext
    private val prefs: SharedPreferences = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private var portalMediaListener: ListenerRegistration? = null
    private var portalContentListener: ListenerRegistration? = null

    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(2500, TimeUnit.MILLISECONDS)
        .readTimeout(3500, TimeUnit.MILLISECONDS)
        .followRedirects(true)
        .build()

    private val _config = MutableStateFlow(loadConfig())
    val config: StateFlow<HotspotConfig> = _config.asStateFlow()

    private val _themeMode = MutableStateFlow(loadThemeMode())
    val themeMode: StateFlow<ThemeMode> = _themeMode.asStateFlow()

    private val _savedCards = MutableStateFlow(loadRecentVouchers())
    val savedCards: StateFlow<List<SavedCard>> = _savedCards.asStateFlow()

    private val _dataSaverEnabled = MutableStateFlow(loadDataSaverEnabled())
    val dataSaverEnabled: StateFlow<Boolean> = _dataSaverEnabled.asStateFlow()

    init {
        startPortalMediaSync()
        startPortalContentSync()
    }

    private fun startPortalMediaSync() {
        runCatching {
            val dbId = appContext.getString(R.string.nitro_firestore_database_id).trim()
            val app = FirebaseApp.getInstance()
            val firestore = if (dbId.isNotEmpty() && dbId != "(default)") {
                FirebaseFirestore.getInstance(app, dbId)
            } else {
                FirebaseFirestore.getInstance(app)
            }
            portalMediaListener = firestore.collection("app_settings")
                .document("portal_media")
                .addSnapshotListener { snap, err ->
                    if (err != null || snap == null || !snap.exists()) return@addSnapshotListener
                    val appsJson = snap.getString("apps_json")
                    val sliderImagesJson = snap.getString("slider_images_json")
                    val sliderVisible = snap.getBoolean("slider_visible") ?: false
                    applyPortalMediaFromCloud(
                        appsJson = appsJson,
                        sliderImagesJson = sliderImagesJson,
                        sliderVisible = sliderVisible
                    )
                }
        }
    }

    private fun startPortalContentSync() {
        runCatching {
            val dbId = appContext.getString(R.string.nitro_firestore_database_id).trim()
            val app = FirebaseApp.getInstance()
            val firestore = if (dbId.isNotEmpty() && dbId != "(default)") {
                FirebaseFirestore.getInstance(app, dbId)
            } else {
                FirebaseFirestore.getInstance(app)
            }
            portalContentListener = firestore.collection("app_settings")
                .document("portal_content")
                .addSnapshotListener { snap, err ->
                    if (err != null || snap == null || !snap.exists()) return@addSnapshotListener
                    val contentJson = snap.getString("content_json") ?: return@addSnapshotListener
                    val updatedBy = snap.getString("updated_by_uid").orEmpty()
                    val updatedAt = snap.getTimestamp("updated_at")?.toDate()?.time
                        ?: System.currentTimeMillis()
                    val current = _config.value
                    val fallback = DropdownContentMath.extractFromConfig(current)
                    val parsed = DropdownContentMath.parseContentJson(
                        contentJson = contentJson,
                        fallback = fallback,
                        updatedByUid = updatedBy,
                        updatedAtMillis = updatedAt
                    )
                    val updated = DropdownContentMath.applyToConfig(current, parsed)
                    _config.value = updated
                    persistConfig(updated)
                }
        }
    }

    private fun applyPortalMediaFromCloud(
        appsJson: String?,
        sliderImagesJson: String?,
        sliderVisible: Boolean
    ) {
        val current = _config.value
        val nextApps = if (!appsJson.isNullOrBlank()) {
            runCatching {
                val arr = JSONArray(appsJson)
                buildList {
                    for (i in 0 until arr.length()) {
                        val item = arr.optJSONObject(i) ?: continue
                        val rawApk = item.optString("apkFile", item.optString("apk_file", "")).trim()
                        val icon = runCatching {
                            NitroAppIconType.valueOf(item.optString("icon", "SIGNAL").uppercase())
                        }.getOrDefault(NitroAppIconType.SIGNAL)
                        add(
                            NitroAppItem(
                                id = item.optString("id", "app-$i"),
                                name = item.optString("name", ""),
                                description = item.optString("description", ""),
                                apkFile = if (isValidCloudUrl(rawApk)) rawApk else "",
                                icon = icon
                            )
                        )
                    }
                }
            }.getOrDefault(current.apps)
        } else {
            current.apps
        }

        val nextSlides = if (!sliderImagesJson.isNullOrBlank()) {
            runCatching {
                val arr = JSONArray(sliderImagesJson)
                buildList {
                    for (i in 0 until arr.length()) {
                        val raw = arr.optJSONObject(i)?.let { obj ->
                            obj.optString("imageUrl", obj.optString("image_url", "")).trim()
                        } ?: arr.optString(i, "").trim()
                        if (isValidCloudUrl(raw, allowDataImage = true)) {
                            add(raw)
                        }
                    }
                }
            }.getOrDefault(emptyList())
        } else {
            emptyList()
        }

        val updated = current.copy(
            apps = nextApps,
            sliderImages = nextSlides,
            imageVisible = sliderVisible && nextSlides.isNotEmpty(),
            imageCount = nextSlides.size.toString(),
            qrScannerUrl = ""
        )
        _config.value = updated
        persistConfig(updated)
    }

    private fun isValidCloudUrl(url: String, allowDataImage: Boolean = false): Boolean {
        val trimmed = url.trim()
        if (trimmed.isEmpty()) return false
        val lower = trimmed.lowercase()
        if (allowDataImage && lower.startsWith("data:image/")) {
            return true
        }
        if (!lower.startsWith("https://")) return false
        if (
            lower.contains("10.0.0.1") ||
            lower.contains("localhost") ||
            lower.contains("127.0.0.1") ||
            lower.endsWith("app1.apk") ||
            lower.endsWith("app2.apk") ||
            lower.endsWith("app3.apk")
        ) {
            return false
        }
        return true
    }

    fun toggleThemeMode() {
        val next = if (_themeMode.value == ThemeMode.DARK) ThemeMode.LIGHT else ThemeMode.DARK
        _themeMode.value = next
        prefs.edit().putString(KEY_THEME_MODE, next.name).apply()
    }

    fun setDataSaverEnabled(enabled: Boolean) {
        _dataSaverEnabled.value = enabled
        prefs.edit().putBoolean(KEY_DATA_SAVER, enabled).apply()
    }

    fun saveRecentVoucher(username: String, password: String = username): List<SavedCard> {
        val cleaned = username.trim()
        if (cleaned.isEmpty()) return _savedCards.value
        val next = buildList {
            add(SavedCard(username = cleaned, password = password))
            addAll(_savedCards.value.filterNot { it.username == cleaned })
        }.take(MAX_SAVED_CARDS)
        _savedCards.value = next
        persistSavedCards(next)
        return next
    }

    fun removeRecentVoucher(username: String): List<SavedCard> {
        val next = _savedCards.value.filterNot { it.username == username }
        _savedCards.value = next
        persistSavedCards(next)
        return next
    }

    fun updateConfig(next: HotspotConfig) {
        _config.value = next
        persistConfig(next)
    }

    fun resetConfigToDefaults() {
        val defaults = DefaultHotspotConfig.config
        _config.value = defaults
        prefs.edit().remove(KEY_CONFIG_JSON).apply()
    }

    suspend fun authenticateVoucher(
        credentials: UniformCardCredentials,
        selectedSpeedValue: String,
        loginEndpoint: String
    ): HotspotLoginResult = withContext(Dispatchers.IO) {
        if (loginEndpoint.startsWith("http://", ignoreCase = true) ||
            loginEndpoint.startsWith("https://", ignoreCase = true)
        ) {
            try {
                val wifiClient = buildWifiBoundHttpClient()
                    ?: return@withContext HotspotLoginResult.RouterRejected(
                        "يرجى الاتصال بشبكة الواي فاي الخاصة بالشبكة أولاً قبل إدخال الكرت"
                    )

                val formattedDomain = HotspotLogic.buildMikrotikDomainParam(
                    speedValue = selectedSpeedValue,
                    blockGoogleUpdates = _dataSaverEnabled.value
                )

                // Step 1: Probe GET /login to auto-negotiate RouterOS HTTP CHAP vs PAP
                var effectivePostUrl = loginEndpoint
                var effectivePassword = credentials.password
                runCatching {
                    val probeReq = Request.Builder().url(loginEndpoint).get().build()
                    wifiClient.newCall(probeReq).execute().use { probeRes ->
                        val probeBody = probeRes.body?.string().orEmpty()
                        val chap = HotspotLogic.extractMikrotikChapChallenge(probeBody)
                        if (chap != null) {
                            effectivePassword = HotspotLogic.computeMikrotikChapResponse(
                                chapId = chap.chapId,
                                password = credentials.password,
                                chapChallenge = chap.chapChallenge
                            )
                            if (!chap.loginActionUrl.isNullOrBlank()) {
                                effectivePostUrl = chap.loginActionUrl
                            }
                        }
                    }
                }

                val formBody = FormBody.Builder()
                    .add("username", credentials.username)
                    .add("password", effectivePassword)
                    .add("domain", formattedDomain)
                    .add("dst", "")
                    .add("popup", "true")
                    .add("var", "callBack")
                    .build()

                val request = Request.Builder()
                    .url(effectivePostUrl)
                    .post(formBody)
                    .build()

                val loginBody: String
                val loginCode: Int
                wifiClient.newCall(request).execute().use { response ->
                    loginCode = response.code
                    loginBody = response.body?.string().orEmpty()
                }

                val loginErr = HotspotLogic.extractMikrotikRouterError(loginBody)
                if (!loginErr.isNullOrBlank()) {
                    return@withContext HotspotLoginResult.RouterRejected(loginErr)
                }
                if (loginCode !in 200..399) {
                    return@withContext HotspotLoginResult.RouterRejected(
                        "رفضت بوابة الهوتسبوت (10.0.0.1) إتمام تسجيل الدخول. تأكد من صلاحية الكرت."
                    )
                }

                val baseUrl = runCatching {
                    val parsed = java.net.URL(effectivePostUrl)
                    val portPart = if (parsed.port != -1 && parsed.port != parsed.defaultPort) ":${parsed.port}" else ""
                    "${parsed.protocol}://${parsed.host}$portPart"
                }.getOrDefault("http://10.0.0.1")

                val statusReq = Request.Builder().url("$baseUrl/status").get().build()
                var statusCode: Int
                var statusBody: String
                wifiClient.newCall(statusReq).execute().use { res ->
                    statusCode = res.code
                    statusBody = res.body?.string().orEmpty()
                }
                var statusEval = HotspotLogic.evaluateMikrotikStatusBody(statusBody, statusCode)

                if (statusEval.isRedirectStub && statusEval.routerError == null) {
                    val varReq = Request.Builder().url("$baseUrl/status?var=callBack").get().build()
                    wifiClient.newCall(varReq).execute().use { res ->
                        if (res.code in 200..399) {
                            statusCode = res.code
                            statusBody = res.body?.string().orEmpty()
                            statusEval = HotspotLogic.evaluateMikrotikStatusBody(statusBody, statusCode)
                        }
                    }
                    if (!statusEval.verifiedLoggedIn && statusEval.routerError == null && !statusEval.hasLoginForm) {
                        val apiReq = Request.Builder().url("$baseUrl/api_status.html").get().build()
                        wifiClient.newCall(apiReq).execute().use { res ->
                            if (res.code in 200..399) {
                                val apiBody = res.body?.string().orEmpty()
                                val apiEval = HotspotLogic.evaluateMikrotikStatusBody(apiBody, res.code)
                                if (apiEval.verifiedLoggedIn || apiEval.routerError != null) {
                                    statusEval = apiEval
                                }
                            }
                        }
                    }
                }

                if (!statusEval.routerError.isNullOrBlank()) {
                    return@withContext HotspotLoginResult.RouterRejected(statusEval.routerError!!)
                }

                if (statusEval.verifiedLoggedIn) {
                    return@withContext HotspotLoginResult.Success(isLiveRouterSession = true)
                }

                return@withContext HotspotLoginResult.RouterRejected(
                    "رفضت بوابة الهوتسبوت (10.0.0.1) تأكيد تسجيل الدخول. تأكد من صلاحية الكرت وعدم انتهاء رصيده."
                )
            } catch (_: Exception) {
                return@withContext HotspotLoginResult.RouterRejected(
                    "تعذر تسجيل الدخول في بوابة الشبكة الفعلية (10.0.0.1). تأكد من اتصالك بشبكة نيترو وأن الكرت صالح."
                )
            }
        }

        HotspotLoginResult.RouterRejected(
            "تعذر الوصول إلى عنوان بوابة الشبكة (10.0.0.1). يرجى التحقق من الاتصال."
        )
    }

    @Suppress("DEPRECATION")
    private fun buildWifiBoundHttpClient(): OkHttpClient? {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? android.net.ConnectivityManager
            ?: return null
        var wifiNet: android.net.Network? = null
        for (network in cm.allNetworks) {
            val caps = cm.getNetworkCapabilities(network) ?: continue
            if (caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI)) {
                if (!caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN)) {
                    wifiNet = network
                    break
                }
                if (wifiNet == null) wifiNet = network
            }
        }
        val target = wifiNet ?: return null
        return httpClient.newBuilder()
            .socketFactory(target.socketFactory)
            .build()
    }

    suspend fun logoutSession(loginEndpoint: String) = withContext(Dispatchers.IO) {
        val logoutUrl = loginEndpoint.replace("/login", "/logout")
        if (logoutUrl.startsWith("http")) {
            try {
                val req = Request.Builder().url(logoutUrl).get().build()
                httpClient.newCall(req).execute().close()
            } catch (_: Exception) {
                // Ignore if running in sandbox mode
            }
        }
    }

    private fun loadThemeMode(): ThemeMode {
        val raw = prefs.getString(KEY_THEME_MODE, ThemeMode.DARK.name)
        return runCatching { ThemeMode.valueOf(raw ?: ThemeMode.DARK.name) }
            .getOrDefault(ThemeMode.DARK)
    }

    private fun loadDataSaverEnabled(): Boolean {
        return prefs.getBoolean(KEY_DATA_SAVER, false)
    }

    private fun loadRecentVouchers(): List<SavedCard> {
        val raw = prefs.getString(KEY_SAVED_CARDS, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val u = obj.optString("username", "").trim()
                    val p = obj.optString("password", u)
                    if (u.isNotEmpty()) {
                        add(SavedCard(username = u, password = p))
                    }
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun persistSavedCards(cards: List<SavedCard>) {
        val arr = JSONArray()
        cards.forEach { card ->
            arr.put(
                JSONObject().apply {
                    put("username", card.username)
                    put("password", card.password)
                }
            )
        }
        prefs.edit().putString(KEY_SAVED_CARDS, arr.toString()).apply()
    }

    private fun loadConfig(): HotspotConfig {
        val raw = prefs.getString(KEY_CONFIG_JSON, null) ?: return DefaultHotspotConfig.config
        val fallback = DefaultHotspotConfig.config
        return try {
            val obj = JSONObject(raw)

            val speeds = obj.optJSONArray("speedOptions")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val item = arr.optJSONObject(i) ?: continue
                        add(
                            SpeedOption(
                                value = item.optString("value", ""),
                                name = item.optString("name", ""),
                                isDefault = item.optBoolean("isDefault", false),
                                visible = item.optBoolean("visible", true)
                            )
                        )
                    }
                }
            } ?: fallback.speedOptions

            val packages = obj.optJSONArray("packages")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val item = arr.optJSONObject(i) ?: continue
                        add(
                            PackageItem(
                                title = item.optString("title", ""),
                                time = item.optString("time", ""),
                                size = item.optString("size", ""),
                                speed = item.optString("speed", ""),
                                price = item.optString("price", "")
                            )
                        )
                    }
                }
            } ?: fallback.packages

            val sales = obj.optJSONArray("salesPoints")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        add(arr.optString(i, ""))
                    }
                }.filter { it.isNotEmpty() }
            } ?: fallback.salesPoints

            val notes = obj.optJSONArray("notes")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        add(arr.optString(i, ""))
                    }
                }.filter { it.isNotEmpty() }
            } ?: fallback.notes

            val apps = obj.optJSONArray("apps")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val item = arr.optJSONObject(i) ?: continue
                        val icon = runCatching {
                            NitroAppIconType.valueOf(item.optString("icon", "SIGNAL"))
                        }.getOrDefault(NitroAppIconType.SIGNAL)
                        val rawApk = item.optString("apkFile", "").trim()
                        add(
                            NitroAppItem(
                                id = item.optString("id", "app-$i"),
                                name = item.optString("name", ""),
                                description = item.optString("description", ""),
                                apkFile = if (isValidCloudUrl(rawApk)) rawApk else "",
                                icon = icon
                            )
                        )
                    }
                }
            } ?: fallback.apps

            val sliderImages = obj.optJSONArray("sliderImages")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val url = arr.optString(i, "").trim()
                        if (isValidCloudUrl(url, allowDataImage = true)) {
                            add(url)
                        }
                    }
                }
            } ?: emptyList()

            val rawLoginEndpoint = obj.optString("loginEndpoint", fallback.loginEndpoint)
            val resolvedLoginEndpoint = if (rawLoginEndpoint.contains("www.n.net", ignoreCase = true)) {
                "http://10.0.0.1/login"
            } else {
                rawLoginEndpoint
            }
            val rawEntertainmentUrl = obj.optString("entertainmentUrl", fallback.entertainmentUrl)
            val resolvedEntertainmentUrl = if (rawEntertainmentUrl.contains("www.n.net", ignoreCase = true)) {
                rawEntertainmentUrl.replace("www.n.net", "10.0.0.1", ignoreCase = true)
            } else {
                rawEntertainmentUrl
            }

            fallback.copy(
                siteName = obj.optString("siteName", fallback.siteName),
                networkBannerTitle = obj.optString("networkBannerTitle", fallback.networkBannerTitle),
                welcomeMessage = obj.optString("welcomeMessage", fallback.welcomeMessage),
                welcomeMessageVisible = obj.optBoolean("welcomeMessageVisible", fallback.welcomeMessageVisible),
                textSlider = obj.optString("textSlider", fallback.textSlider),
                speedOptions = speeds,
                imageCount = sliderImages.size.toString(),
                imageVisible = obj.optBoolean("imageVisible", fallback.imageVisible) && sliderImages.isNotEmpty(),
                sliderImages = sliderImages,
                packages = packages,
                offers = obj.optString("offers", fallback.offers),
                salesPoints = sales,
                notes = notes,
                entertainmentUrl = resolvedEntertainmentUrl,
                liveBroadcastUrl = obj.optString("liveBroadcastUrl", fallback.liveBroadcastUrl),
                whatsappNumber = obj.optString("whatsappNumber", fallback.whatsappNumber),
                phoneNumber = obj.optString("phoneNumber", fallback.phoneNumber),
                smsErrorNumber = obj.optString("smsErrorNumber", fallback.smsErrorNumber),
                loginEndpoint = resolvedLoginEndpoint,
                qrScannerUrl = "",
                tryCount = obj.optInt("tryCount", fallback.tryCount),
                blockTimeMinutes = obj.optInt("blockTimeMinutes", fallback.blockTimeMinutes),
                showPasswordField = obj.optBoolean("showPasswordField", fallback.showPasswordField),
                developerName = obj.optString("developerName", fallback.developerName),
                developerArabicName = obj.optString("developerArabicName", fallback.developerArabicName),
                apps = apps
            )
        } catch (_: Exception) {
            fallback
        }
    }

    private fun persistConfig(config: HotspotConfig) {
        val obj = JSONObject().apply {
            put("siteName", config.siteName)
            put("networkBannerTitle", config.networkBannerTitle)
            put("welcomeMessage", config.welcomeMessage)
            put("welcomeMessageVisible", config.welcomeMessageVisible)
            put("textSlider", config.textSlider)
            put("imageCount", config.imageCount)
            put("imageVisible", config.imageVisible)
            put("offers", config.offers)
            put("entertainmentUrl", config.entertainmentUrl)
            put("liveBroadcastUrl", config.liveBroadcastUrl)
            put("whatsappNumber", config.whatsappNumber)
            put("phoneNumber", config.phoneNumber)
            put("smsErrorNumber", config.smsErrorNumber)
            put("loginEndpoint", config.loginEndpoint)
            put("qrScannerUrl", config.qrScannerUrl)
            put("tryCount", config.tryCount)
            put("blockTimeMinutes", config.blockTimeMinutes)
            put("showPasswordField", config.showPasswordField)
            put("developerName", config.developerName)
            put("developerArabicName", config.developerArabicName)

            put(
                "speedOptions",
                JSONArray().apply {
                    config.speedOptions.forEach { sp ->
                        put(
                            JSONObject().apply {
                                put("value", sp.value)
                                put("name", sp.name)
                                put("isDefault", sp.isDefault)
                                put("visible", sp.visible)
                            }
                        )
                    }
                }
            )
            put(
                "packages",
                JSONArray().apply {
                    config.packages.forEach { pkg ->
                        put(
                            JSONObject().apply {
                                put("title", pkg.title)
                                put("time", pkg.time)
                                put("size", pkg.size)
                                put("speed", pkg.speed)
                                put("price", pkg.price)
                            }
                        )
                    }
                }
            )
            put(
                "salesPoints",
                JSONArray().apply {
                    config.salesPoints.forEach { put(it) }
                }
            )
            put(
                "notes",
                JSONArray().apply {
                    config.notes.forEach { put(it) }
                }
            )
            put(
                "sliderImages",
                JSONArray().apply {
                    config.sliderImages.forEach { put(it) }
                }
            )
            put(
                "apps",
                JSONArray().apply {
                    config.apps.forEach { app ->
                        put(
                            JSONObject().apply {
                                put("id", app.id)
                                put("name", app.name)
                                put("description", app.description)
                                put("apkFile", app.apkFile)
                                put("icon", app.icon.name)
                            }
                        )
                    }
                }
            )
        }
        prefs.edit().putString(KEY_CONFIG_JSON, obj.toString()).apply()
    }

    companion object {
        private const val PREFS_NAME = "nitro_hotspot_prefs"
        private const val KEY_THEME_MODE = "nitro_theme"
        private const val KEY_DATA_SAVER = "nitro_data_saver"
        private const val KEY_SAVED_CARDS = "nitro_saved_cards"
        private const val KEY_CONFIG_JSON = "nitro_config_json"
        private const val MAX_SAVED_CARDS = 8
    }
}
