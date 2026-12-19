package com.nitro.hotspot.utils

import com.nitro.hotspot.data.model.HotspotConfig
import com.nitro.hotspot.data.model.PackageItem
import org.json.JSONArray
import org.json.JSONObject

data class PortalDropdownContentConfig(
    val packages: List<PackageItem>,
    val offers: String,
    val salesPoints: List<String>,
    val networkBannerTitle: String,
    val textSlider: String,
    val whatsappNumber: String,
    val phoneNumber: String,
    val smsErrorNumber: String,
    val loginEndpoint: String,
    val notes: List<String>,
    val updatedAtMillis: Long = 0L,
    val updatedByUid: String = ""
)

data class DropdownContentValidationResult(
    val valid: Boolean,
    val errorAr: String? = null
)

object DropdownContentMath {
    const val MAX_PACKAGES = 30
    const val MAX_SALES_POINTS = 120
    const val MAX_NOTES = 40
    const val MAX_PACKAGE_FIELD_LEN = 80
    const val MAX_PRICE_LEN = 60
    const val MAX_OFFER_LEN = 600
    const val MAX_SALES_POINT_LEN = 140
    const val MAX_NOTE_LEN = 300
    const val MAX_BANNER_TITLE_LEN = 120
    const val MAX_NETWORK_SUMMARY_LEN = 1200
    const val MAX_PHONE_LEN = 32
    const val MAX_ENDPOINT_LEN = 200
    const val MAX_SERIALIZED_JSON_BYTES = 60_000

    private val ENDPOINT_REGEX = Regex("^https?://[^\\s/$.?#].[^\\s]*$", RegexOption.IGNORE_CASE)

    fun extractFromConfig(config: HotspotConfig): PortalDropdownContentConfig =
        PortalDropdownContentConfig(
            packages = config.packages.map { it.copy() },
            offers = config.offers,
            salesPoints = config.salesPoints.toList(),
            networkBannerTitle = config.networkBannerTitle,
            textSlider = config.textSlider,
            whatsappNumber = config.whatsappNumber,
            phoneNumber = config.phoneNumber,
            smsErrorNumber = config.smsErrorNumber,
            loginEndpoint = config.loginEndpoint,
            notes = config.notes.toList()
        )

    fun sanitize(
        draft: PortalDropdownContentConfig,
        fallback: PortalDropdownContentConfig
    ): PortalDropdownContentConfig {
        val cleanPackages = draft.packages.mapNotNull { pkg ->
            val title = pkg.title.trim().take(MAX_PACKAGE_FIELD_LEN)
            val price = pkg.price.trim().take(MAX_PRICE_LEN)
            val time = pkg.time.trim().take(MAX_PACKAGE_FIELD_LEN)
            val size = pkg.size.trim().take(MAX_PACKAGE_FIELD_LEN)
            val speed = pkg.speed.trim().take(MAX_PACKAGE_FIELD_LEN).ifEmpty { "اختيارية" }
            if (title.isEmpty() && price.isEmpty() && time.isEmpty() && size.isEmpty()) {
                null
            } else {
                PackageItem(
                    title = title,
                    time = time,
                    size = size,
                    speed = speed,
                    price = price
                )
            }
        }.take(MAX_PACKAGES)

        val cleanSalesPoints = draft.salesPoints
            .map { it.trim().take(MAX_SALES_POINT_LEN) }
            .filter { it.isNotEmpty() }
            .take(MAX_SALES_POINTS)

        val cleanNotes = draft.notes
            .map { it.trim().take(MAX_NOTE_LEN) }
            .filter { it.isNotEmpty() }
            .take(MAX_NOTES)

        val cleanOffers = draft.offers.trim().take(MAX_OFFER_LEN)
        val cleanBannerTitle = draft.networkBannerTitle.trim().take(MAX_BANNER_TITLE_LEN)
            .ifEmpty { fallback.networkBannerTitle }
        val cleanTextSlider = draft.textSlider.trim().take(MAX_NETWORK_SUMMARY_LEN)
        val cleanWhatsapp = draft.whatsappNumber.trim().take(MAX_PHONE_LEN).removePrefix("+")
        val cleanPhone = draft.phoneNumber.trim().take(MAX_PHONE_LEN)
        val cleanSms = draft.smsErrorNumber.trim().take(MAX_PHONE_LEN)
        val rawEndpoint = draft.loginEndpoint.trim().take(MAX_ENDPOINT_LEN)
        val cleanEndpoint = rawEndpoint.ifEmpty { fallback.loginEndpoint }

        return PortalDropdownContentConfig(
            packages = cleanPackages,
            offers = cleanOffers,
            salesPoints = cleanSalesPoints,
            networkBannerTitle = cleanBannerTitle,
            textSlider = cleanTextSlider,
            whatsappNumber = cleanWhatsapp,
            phoneNumber = cleanPhone,
            smsErrorNumber = cleanSms,
            loginEndpoint = cleanEndpoint,
            notes = cleanNotes,
            updatedAtMillis = draft.updatedAtMillis.coerceAtLeast(0L),
            updatedByUid = draft.updatedByUid.trim().take(128)
        )
    }

    fun validate(draft: PortalDropdownContentConfig): DropdownContentValidationResult {
        if (draft.packages.isEmpty()) {
            return DropdownContentValidationResult(
                valid = false,
                errorAr = "يجب الإبقاء على باقة واحدة على الأقل داخل قسم أسعار الكروت."
            )
        }
        if (draft.packages.size > MAX_PACKAGES) {
            return DropdownContentValidationResult(
                valid = false,
                errorAr = "الحد الأقصى للباقات هو $MAX_PACKAGES باقة."
            )
        }
        draft.packages.forEachIndexed { idx, pkg ->
            if (pkg.title.isBlank()) {
                return DropdownContentValidationResult(
                    valid = false,
                    errorAr = "يرجى إدخال عنوان للباقة رقم ${idx + 1}."
                )
            }
            if (pkg.price.isBlank()) {
                return DropdownContentValidationResult(
                    valid = false,
                    errorAr = "يرجى إدخال السعر للباقة \"${pkg.title.trim()}\"."
                )
            }
        }
        if (draft.networkBannerTitle.isBlank()) {
            return DropdownContentValidationResult(
                valid = false,
                errorAr = "يرجى إدخال اسم/عنوان الشبكة في قسم الشبكة والتواصل."
            )
        }
        val ep = draft.loginEndpoint.trim()
        if (ep.isNotEmpty() && !ENDPOINT_REGEX.matches(ep)) {
            return DropdownContentValidationResult(
                valid = false,
                errorAr = "رابط نقطة اتصال النظام غير صالح (يجب أن يبدأ بـ http:// أو https://)."
            )
        }
        val jsonLen = serializeContentJson(draft).length
        if (jsonLen > MAX_SERIALIZED_JSON_BYTES) {
            return DropdownContentValidationResult(
                valid = false,
                errorAr = "حجم بيانات القائمة المنسدلة تجاوز الحد السحابي المسموح."
            )
        }
        return DropdownContentValidationResult(valid = true, errorAr = null)
    }

    fun applyToConfig(baseConfig: HotspotConfig, content: PortalDropdownContentConfig): HotspotConfig {
        val fallback = extractFromConfig(baseConfig)
        val sanitized = sanitize(content, fallback)
        val safeEndpoint = if (ENDPOINT_REGEX.matches(sanitized.loginEndpoint)) {
            sanitized.loginEndpoint
        } else {
            fallback.loginEndpoint
        }
        return baseConfig.copy(
            packages = sanitized.packages,
            offers = sanitized.offers,
            salesPoints = sanitized.salesPoints,
            networkBannerTitle = sanitized.networkBannerTitle,
            textSlider = sanitized.textSlider,
            whatsappNumber = sanitized.whatsappNumber,
            phoneNumber = sanitized.phoneNumber,
            smsErrorNumber = sanitized.smsErrorNumber,
            loginEndpoint = safeEndpoint,
            notes = sanitized.notes
        )
    }

    fun serializeContentJson(content: PortalDropdownContentConfig): String {
        val obj = JSONObject()
        val pkgArr = JSONArray()
        content.packages.forEach { pkg ->
            pkgArr.put(
                JSONObject().apply {
                    put("title", pkg.title)
                    put("time", pkg.time)
                    put("size", pkg.size)
                    put("speed", pkg.speed)
                    put("price", pkg.price)
                }
            )
        }
        val salesArr = JSONArray().apply {
            content.salesPoints.forEach { put(it) }
        }
        val notesArr = JSONArray().apply {
            content.notes.forEach { put(it) }
        }
        obj.put("packages", pkgArr)
        obj.put("offers", content.offers)
        obj.put("salesPoints", salesArr)
        obj.put("networkBannerTitle", content.networkBannerTitle)
        obj.put("textSlider1", content.textSlider)
        obj.put("whatsappNumber", content.whatsappNumber)
        obj.put("phoneNumber", content.phoneNumber)
        obj.put("smsErrorNumber", content.smsErrorNumber)
        obj.put("loginEndpoint", content.loginEndpoint)
        obj.put("note", notesArr)
        return obj.toString()
    }

    fun parseContentJson(
        contentJson: String?,
        fallback: PortalDropdownContentConfig,
        updatedByUid: String = "",
        updatedAtMillis: Long = 0L
    ): PortalDropdownContentConfig {
        if (contentJson.isNullOrBlank()) return fallback
        return runCatching {
            val obj = JSONObject(contentJson)
            val packages = obj.optJSONArray("packages")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val item = arr.optJSONObject(i) ?: continue
                        add(
                            PackageItem(
                                title = item.optString("title", ""),
                                time = item.optString("time", ""),
                                size = item.optString("size", ""),
                                speed = item.optString("speed", "اختيارية"),
                                price = item.optString("price", "")
                            )
                        )
                    }
                }
            } ?: fallback.packages

            val salesPoints = obj.optJSONArray("salesPoints")?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val v = arr.optString(i, "")
                        if (v.isNotBlank()) add(v)
                    }
                }
            } ?: fallback.salesPoints

            val notes = (obj.optJSONArray("note") ?: obj.optJSONArray("notes"))?.let { arr ->
                buildList {
                    for (i in 0 until arr.length()) {
                        val v = arr.optString(i, "")
                        if (v.isNotBlank()) add(v)
                    }
                }
            } ?: fallback.notes

            val draft = PortalDropdownContentConfig(
                packages = packages,
                offers = if (obj.has("offers")) obj.optString("offers", "") else fallback.offers,
                salesPoints = salesPoints,
                networkBannerTitle = obj.optString("networkBannerTitle", fallback.networkBannerTitle),
                textSlider = if (obj.has("textSlider1")) {
                    obj.optString("textSlider1", "")
                } else if (obj.has("textSlider")) {
                    obj.optString("textSlider", "")
                } else {
                    fallback.textSlider
                },
                whatsappNumber = if (obj.has("whatsappNumber")) {
                    obj.optString("whatsappNumber", "")
                } else {
                    fallback.whatsappNumber
                },
                phoneNumber = if (obj.has("phoneNumber")) {
                    obj.optString("phoneNumber", "")
                } else {
                    fallback.phoneNumber
                },
                smsErrorNumber = if (obj.has("smsErrorNumber")) {
                    obj.optString("smsErrorNumber", "")
                } else {
                    fallback.smsErrorNumber
                },
                loginEndpoint = obj.optString("loginEndpoint", fallback.loginEndpoint),
                notes = notes,
                updatedAtMillis = updatedAtMillis,
                updatedByUid = updatedByUid
            )
            val sanitized = sanitize(draft, fallback)
            val safeEndpoint = if (ENDPOINT_REGEX.matches(sanitized.loginEndpoint)) {
                sanitized.loginEndpoint
            } else {
                fallback.loginEndpoint
            }
            sanitized.copy(loginEndpoint = safeEndpoint)
        }.getOrDefault(fallback)
    }

    fun <T> moveItem(list: List<T>, index: Int, up: Boolean): List<T> {
        val target = if (up) index - 1 else index + 1
        if (index !in list.indices || target !in list.indices) return list
        val copy = list.toMutableList()
        val item = copy.removeAt(index)
        copy.add(target, item)
        return copy
    }

    fun countTotalItems(config: HotspotConfig): Int =
        config.packages.size + config.salesPoints.size + config.notes.size
}
