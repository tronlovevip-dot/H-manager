# NITRO 5G-NET Native Android Architecture

NITRO 5G-NET is a 100% Native Android application built with **Kotlin 2.0.21**, **Jetpack Compose (Material 3)**, **Firebase Authentication & Cloud Firestore**, **Room (KSP)**, **Navigation Compose**, **OkHttp 4**, **CameraX + MLKit**, and **Clean MVVM** architecture — with zero `WebView`, zero HTML/CSS/JS, and zero binary image assets (pure XML Vector Drawables and Jetpack Compose `Canvas`).

---

## 1. Directory & Package Overview

```text
app/src/main/java/com/nitro/hotspot/
├── NitroApplication.kt              # Application entry point initializing AppContainer
├── MainActivity.kt                  # Single-activity host applying NitroTheme (RTL + Edge-to-Edge)
├── di/
│   └── AppContainer.kt              # Manual dependency injection (Room, AuthRepository, Hotspot, SpeedTest)
├── navigation/
│   ├── NitroRoutes.kt               # Centralized auth, bottom-nav & utility sub-screen routes
│   ├── AppNavGraph.kt               # Material 3 Bottom Navigation Bar & Auth-gated NavHost
│   └── NitroNavHost.kt              # Delegates cleanly to AppNavGraph
├── data/
│   ├── local/
│   │   ├── UserCacheEntity.kt       # Room entity caching verified subscriber metadata offline
│   │   ├── UserCacheDao.kt          # Room DAO queries & cache clearing
│   │   ├── DailyUsageEntity.kt      # Room daily_usage table ("yyyy-MM-dd", voucherCode, bytesUsed, secondsUsed)
│   │   ├── DailyUsageDao.kt         # Room DAO for daily/weekly/monthly usage queries
│   │   ├── VoucherVaultEntity.kt    # Room offline cache for cloud-backed Voucher Vault (with is_gift)
│   │   ├── VoucherVaultDao.kt       # Room DAO for saved & automatic WIN gift vouchers
│   │   └── NitroDatabase.kt         # Room database singleton compiled with KSP (v3)
│   ├── model/
│   │   ├── AuthModels.kt            # AuthSessionState, UserProfile, AuthActionResult, AuthErrorField
│   │   ├── HotspotModels.kt         # Domain models (Config, Session, PackageItem, SpeedOption, Enums)
│   │   ├── SpeedTestModels.kt       # Real speed test phase, progress, and gauge geometry models
│   │   ├── UsageAndVaultModels.kt   # MikroTik api_status, Daily/Weekly/Monthly, Voucher Vault & App Wi-Fi models
│   │   ├── LuckGameModels.kt        # LuckGameType (WHEEL/ARROW), status/play responses, WheelSliceSpec
│   │   └── ChatModels.kt            # Real-time ChatMessage & SupportChatThreadSummary models
│   └── repository/
│       ├── AuthRepository.kt        # Firebase Auth, Firestore pre-signup uniqueness, real-time deletion listener
│       ├── MikrotikUsageRepository.kt # OkHttp 10.0.0.1/api_status.html polling, reset-safe deltas & Firestore sync
│       ├── VoucherVaultRepository.kt # Cloud Firestore & Room Voucher Vault + WIN gift auto-saver
│       ├── AppDataUsageRepository.kt # Android NetworkStatsManager (TYPE_WIFI) + PackageManager per-app monitor
│       ├── LuckGameRepository.kt    # HttpURLConnection Apps Script (with 302 redirects) + game_winners & vault sync
│       ├── SupportChatRepository.kt # Cloud Firestore chats/{uid}/messages live stream & atomic batch writes
│       ├── DefaultHotspotConfig.kt  # Default RouterOS portal packages, speed profiles, sales points
│       ├── HotspotRepository.kt     # SharedPreferences storage + RouterOS HTTP auth/logout calls
│       ├── SpeedTestRepository.kt   # OkHttp real latency, jitter, download & upload measurement
│       └── NetworkMonitorRepository.kt # ConnectivityManager reactive online/offline Flow
├── viewmodel/
│   ├── AuthViewModel.kt             # Registration, Yemen Mobile validation, verification & reset state
│   ├── UsageAnalyticsViewModel.kt   # Daily/Weekly/Monthly consumption & router telemetry state
│   ├── VoucherVaultViewModel.kt     # Cloud voucher vault management & clipboard helpers
│   ├── AppDataUsageViewModel.kt     # Per-app Wi-Fi traffic & Usage Access permission flow
│   ├── LuckGameViewModel.kt         # Shared attempts pool, wheel/arrow state & 15s prize countdown
│   ├── SupportChatViewModel.kt      # Real-time customer/admin chat state & composer
│   ├── MainViewModel.kt             # App-wide ThemeMode StateFlow
│   ├── PortalViewModel.kt           # Login validation, live telemetry, balance curve, speed test
│   ├── AppsViewModel.kt             # Companion apps catalog & developer profile
│   └── ConfigEditorViewModel.kt     # Dynamic hotspot settings & speed tier persistence
├── ui/
│   ├── theme/
│   │   ├── Color.kt                 # Obsidian glassmorphic dark (#070B14) & light tokens
│   │   ├── Type.kt                  # Material 3 typography scale
│   │   └── Theme.kt                 # NitroTheme enforcing Arabic LayoutDirection.Rtl globally
│   ├── components/
│   │   ├── GlassContainers.kt       # NitroAmbientBackground, GlassDockContainer, CyberGlassCard
│   │   ├── NitroCyberEmblem.kt      # Frameless animated Canvas plexus emblem for #000000 headers
│   │   ├── HeaderStatusBar.kt       # Full-width #000000 bar with live green/red pulse badge
│   │   ├── VoucherCommandDeck.kt    # Right-side digital fingerprint login + normalized voucher field
│   │   ├── SpeedSelectorGrid.kt     # Animated cyan border speed tier selector grid
│   │   ├── DataSaverModule.kt       # "إيقاف التحديثات" Google updates shield toggle
│   │   ├── UtilityActionGrid.kt     # Sales points, QR scanner, pricing, info, WhatsApp & phone actions
│   │   ├── BalanceAreaChart.kt      # Radial balance ring + interactive Bezier area spline chart
│   │   ├── RealSpeedGaugePanel.kt   # Logarithmic 240-deg speedometer gauge + bar visualizer
│   │   ├── InfoBottomSheets.kt      # Material 3 ModalBottomSheet for pricing, sales points, info
│   │   └── QRScannerDialog.kt       # CameraX live preview + MLKit QR decoding + gallery scan
│   └── screens/
│       ├── auth/
│       │   ├── AuthUiState.kt       # Immutable state for Login, Register, Verification, Password Reset
│       │   ├── AuthFormComponents.kt # Glassmorphic text fields, cyber buttons, alert banners
│       │   ├── LoginScreen.kt       # Subscriber login & admin-deletion notice banner
│       │   ├── RegisterScreen.kt    # Yemen Mobile (77xxxxxxx) signup + Firestore duplicate protection
│       │   ├── EmailVerificationScreen.kt # Verification gate with Check & Resend actions
│       │   └── ForgotPasswordScreen.kt    # Password reset email flow
│       ├── analytics/
│       │   ├── UsageAnalyticsUiState.kt
│       │   └── UsageAnalyticsScreen.kt    # Daily/Weekly/Monthly MikroTik analytics dashboard
│       ├── vault/
│       │   ├── VoucherVaultUiState.kt
│       │   └── VoucherVaultScreen.kt      # Cloud-synced Voucher Vault & WIN gift card manager
│       ├── appusage/
│       │   ├── AppDataUsageUiState.kt
│       │   └── AppDataUsageScreen.kt      # Per-app Wi-Fi monitor & Usage Access permission card
│       ├── games/
│       │   ├── LuckGamesUiState.kt
│       │   ├── LuckWheelCanvas.kt         # Animated Compose Canvas spinning wheel
│       │   ├── ArrowGameCanvas.kt         # Interactive bow & bullseye Compose Canvas archery game
│       │   └── LuckGamesScreen.kt         # Dual Luck Games, voucher check & 15s prize countdown
│       ├── chat/
│       │   ├── SupportChatUiState.kt
│       │   └── SupportChatScreen.kt       # Real-time RTL Customer-to-Admin support chat
│       ├── admin/
│       │   ├── AdminDashboardScreen.kt    # Super Admin shell, header, back stack & tab router
│       │   ├── AdminControlHubSection.kt  # KPI strip, hub grid & 1-tap Priority Action Alerts
│       │   ├── AdminUsersTab.kt           # Subscriber directory, filtering & account actions
│       │   ├── AdminWinnersTab.kt         # Winners archive, delivery status & cleanup
│       │   ├── AdminPrizesTab.kt          # Encrypted prize voucher inventory management
│       │   ├── AdminInboxTab.kt           # Support inbox & real-time thread detail pane
│       │   ├── AdminDatabaseControlTab.kt # Hybrid sync, Room storage & backup controls
│       │   ├── AdminAdsControlTab.kt      # Ad campaigns, editor dialog & media usage
│       │   ├── AdminWheelControlTab.kt    # Scratch cards & prize probability rules
│       │   ├── AdminDropdownContentTab.kt # Portal pricing, sales points & info editor
│       │   └── AdminTopConsumersTab.kt    # Weekly leaderboard & archived winners
│       ├── profile/
│       │   ├── ProfileScreen.kt           # Subscriber profile, theme switcher & shortcuts
│       │   ├── ProfileAccountDialogs.kt   # Edit profile, password & avatar studio dialogs
│       │   └── ProfileGiftBoxModal.kt     # Luxury NITRO Gift Box modal & soft-delete flow
│       ├── portal/
│       │   ├── PortalUiState.kt
│       │   └── PortalScreen.kt      # Login, Active Telemetry Status, and Block Countdown views
│       ├── apps/
│       │   ├── AppsUiState.kt
│       │   └── AppsScreen.kt        # Developer showcase (MOHAMMED TAHA) & Nitro APK catalog
│       └── editor/
│           ├── ConfigEditorUiState.kt
│           └── ConfigEditorScreen.kt # Native portal config & speed profile editor
└── utils/
    ├── AuthValidator.kt             # Pure Kotlin Yemen Mobile (^77\d{7}$) & credential validators
    ├── UsageAnalyticsMath.kt        # Pure Kotlin MikroTik JSON parser, reset-safe delta math, WIN detection
    ├── LuckGameLogic.kt             # Pure Kotlin Apps Script JSON parser & scratch/gift box math
    ├── PredictiveIntelligenceMath.kt # Pure Kotlin smart paste, session runway, usage forecast & admin alerts
    ├── HotspotLogic.kt              # Pure Kotlin business logic (Arabic numerals, bytes, chart math)
    ├── SpeedTestMath.kt             # Pure Kotlin Mbps, jitter, logarithmic arc math
    └── AndroidSystemBridge.kt       # Native Vibrator, Clipboard, Usage Access Settings, Captive Portal reporting
```

---

## 2. How to Plug In a New Feature / Screen

1. **Create Domain Models & Repository Methods** (if needed):
   - Add immutable Kotlin `data class` models inside `data/model/`.
   - Add Room entities/DAOs under `data/local/` and register them in `NitroDatabase.kt` (increment DB version).
   - Expose suspend functions or `Flow` streams on a repository in `data/repository/` and register it in `di/AppContainer.kt`.

2. **Create Screen State & ViewModel**:
   - Create `ui/screens/<feature>/<Feature>UiState.kt` describing all UI state immutably.
   - Create `viewmodel/<Feature>ViewModel.kt` extending `ViewModel` with a `companion object { fun provideFactory(container: AppContainer) }`.

3. **Build Pure Composable Screen & Reusable Widgets**:
   - Place shared widgets under `ui/components/` using `LocalNitroColors.current` for theme tokens (`#00F0FF` cyan, `#F5B041` gold, `#070B14` obsidian glass).
   - Place the feature screen composable in `ui/screens/<feature>/<Feature>Screen.kt` collecting state with `collectAsStateWithLifecycle()`.

4. **Register Route in `navigation/`**:
   - Add a route constant to `navigation/NitroRoutes.kt`.
   - Add a `composable(...)` block inside `navigation/AppNavGraph.kt` wiring callbacks to navigation actions and respecting the `AuthSessionState` gate and Material 3 Bottom Navigation Bar.

---

## 3. Build & CI Compatibility

- **JDK**: 17 (`temurin`)
- **Gradle**: `8.9` (`gradle/actions/setup-gradle@v4` executing `gradle assembleDebug --no-daemon --stacktrace`)
- **AGP**: `8.6.1` | **Kotlin**: `2.0.21` (`org.jetbrains.kotlin.plugin.compose` + KSP `2.0.21-1.0.27`)
- **Compose BOM**: `2024.09.03` | **SDK**: `minSdk = 24`, `compileSdk = 35`, `targetSdk = 35`
- **Firebase & Persistence**: `firebase-bom:33.7.0` (`firebase-auth-ktx`, `firebase-firestore-ktx`), `com.google.gms.google-services`, Room `2.6.1`
- **Assets**: 100% Vector Drawables & Compose `Canvas` (zero `.png`, `.jpg`, `.webp`, or `.jar` files).
