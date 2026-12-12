package com.nitro.hotspot.data.model

enum class NitroAppIconType {
    SIGNAL,
    TV,
    SHIELD
}

data class SpeedOption(
    val value: String,
    val name: String,
    val isDefault: Boolean = false,
    val visible: Boolean = true
)

data class PackageItem(
    val title: String,
    val time: String,
    val size: String,
    val speed: String,
    val price: String
)

data class NitroAppItem(
    val id: String,
    val name: String,
    val description: String,
    val apkFile: String,
    val icon: NitroAppIconType
)

data class HotspotConfig(
    val siteName: String,
    val networkBannerTitle: String,
    val welcomeMessage: String,
    val welcomeMessageVisible: Boolean,
    val textSlider: String,
    val speedOptions: List<SpeedOption>,
    val imageCount: String,
    val imageVisible: Boolean,
    val sliderImages: List<String> = emptyList(),
    val packages: List<PackageItem>,
    val offers: String,
    val salesPoints: List<String>,
    val notes: List<String>,
    val entertainmentUrl: String,
    val liveBroadcastUrl: String,
    val whatsappNumber: String,
    val phoneNumber: String,
    val smsErrorNumber: String,
    val loginEndpoint: String,
    val qrScannerUrl: String,
    val tryCount: Int,
    val blockTimeMinutes: Int,
    val showPasswordField: Boolean,
    val developerName: String,
    val developerArabicName: String,
    val apps: List<NitroAppItem>
)

data class SavedCard(
    val username: String,
    val password: String
)

data class SimulatedSession(
    val loggedIn: Boolean = false,
    val username: String = "77410293",
    val ip: String = "10.0.0.145",
    val speedValue: String = "1M/2M",
    val blockGoogleUpdates: Boolean = false,
    val bytesIn: Long = 145L * 1024L * 1024L,
    val bytesOut: Long = 612L * 1024L * 1024L,
    val remainBytesTotal: Long = 2943L * 1024L * 1024L,
    val sessionTimeLeft: String = "6d18h42m15s",
    val uptime: String = "1h24m10s"
)

enum class HotspotScreenMode {
    LOGIN,
    STATUS,
    BLOCKED
}

enum class InfoSheetKind {
    PRICE,
    SELL_POINT,
    INFO
}

enum class ThemeMode {
    DARK,
    LIGHT
}

enum class HapticStyle {
    LIGHT,
    MEDIUM,
    SUCCESS,
    ERROR
}
