package com.nitro.hotspot

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.CaptivePortal
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.net.VpnService
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import com.google.firebase.messaging.FirebaseMessaging
import com.nitro.hotspot.alerts.NitroFirebaseMessagingService
import com.nitro.hotspot.alerts.NitroLiveConnectionService
import com.nitro.hotspot.alerts.NitroLiveNotificationPrefs
import com.nitro.hotspot.alerts.NitroNotificationActionReceiver
import com.nitro.hotspot.alerts.NitroNotificationHelper
import com.nitro.hotspot.data.repository.FirewallRepository
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.firewall.NitroAppFirewallVpnService
import com.nitro.hotspot.network.NetworkGuardEvaluation
import com.nitro.hotspot.network.NetworkGuardStatus
import com.nitro.hotspot.ota.NitroOtaManager
import com.nitro.hotspot.utils.AndroidSystemBridge
import com.nitro.hotspot.web.NitroWebAssetHandler
import com.nitro.hotspot.web.NitroWebBridge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Single-Source-of-Truth Android host activity.
 *
 * Renders the exact bundled Web frontend (`app/src/main/assets/`) inside a
 * full-screen, hardware-accelerated WebView served from `https://appassets.androidplatform.net/`
 * with full native bridge integration (`window.AndroidBridge`), camera permission
 * forwarding (QR scanner), native file picker (avatars/ads), and deep-link routing.
 */
class MainActivity : ComponentActivity() {

    private lateinit var appContainer: AppContainer
    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var nativeBridge: NitroWebBridge
    private lateinit var mikrotikBridgePlugin: MikrotikBridgePlugin
    @Volatile
    private var isWebLoaded: Boolean = false

    private var pendingDeepLinkRoute: String? = null
    private var pendingDeepLinkPackage: String? = null
    private var pendingDeepLinkAlertType: String? = null
    @Volatile
    private var pendingGoogleAuthState: String? = null
    @Volatile
    private var pendingGoogleAuthResultJson: String? = null
    @Volatile
    private var isCustomTabAuthActive: Boolean = false
    @Volatile
    private var customTabLaunchedAtMillis: Long = 0L

    private var pendingFilePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraPermissionRequest: PermissionRequest? = null
    private var pendingWebMediaPermissionRequest: PermissionRequest? = null
    @Volatile
    private var pendingFirewallPackageToBlock: String? = null
    private var firewallReceiverRegistered: Boolean = false
    private var snoozeReceiverRegistered: Boolean = false
    private var liveNotificationReceiverRegistered: Boolean = false
    private var fcmReceiverRegistered: Boolean = false

    private val otaProgressListener: (NitroOtaManager.OtaProgressSnapshot) -> Unit = { snapshot ->
        dispatchOtaProgressToWeb(snapshot.toJsonObject().toString())
    }

    private val firewallStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == NitroAppFirewallVpnService.ACTION_FIREWALL_STATE_CHANGED) {
                dispatchFirewallStateToWeb(consentCancelled = false)
            }
        }
    }

    private val notificationSnoozeReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == NitroNotificationActionReceiver.ACTION_SNOOZE_STATE_CHANGED) {
                val untilMillis = intent.getLongExtra(
                    NitroNotificationActionReceiver.EXTRA_SNOOZE_UNTIL_MILLIS,
                    NitroNotificationHelper.getNotificationSnoozeUntilMillis(this@MainActivity)
                )
                dispatchNotificationSnoozeStateToWeb(untilMillis)
            }
        }
    }

    private val liveNotificationStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == NitroLiveConnectionService.ACTION_STATE_CHANGED) {
                dispatchLiveNotificationStateToWeb()
            }
        }
    }

    private val fcmEventsReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                NitroFirebaseMessagingService.ACTION_FCM_TOKEN_UPDATED -> {
                    val token = intent.getStringExtra(NitroFirebaseMessagingService.EXTRA_FCM_TOKEN)
                        ?.trim()
                        .orEmpty()
                    if (token.length >= 20 && isWebLoaded && ::webView.isInitialized) {
                        val detailJson = JSONObject().apply { put("token", token) }.toString()
                        val script =
                            "window.dispatchEvent(new CustomEvent('nitro:fcm-token', { detail: $detailJson }));"
                        webView.post { webView.evaluateJavascript(script, null) }
                    }
                }
                NitroFirebaseMessagingService.ACTION_FCM_MESSAGE_RECEIVED -> {
                    if (!isWebLoaded || !::webView.isInitialized) return
                    val id = intent.getStringExtra(NitroFirebaseMessagingService.EXTRA_FCM_MESSAGE_ID)
                        ?.trim()
                        .orEmpty()
                        .ifEmpty { "fcm_${System.currentTimeMillis()}" }
                    val title = intent.getStringExtra(NitroFirebaseMessagingService.EXTRA_FCM_TITLE)
                        ?.trim()
                        .orEmpty()
                    val body = intent.getStringExtra(NitroFirebaseMessagingService.EXTRA_FCM_BODY)
                        ?.trim()
                        .orEmpty()
                    val rawDataJson = intent.getStringExtra(NitroFirebaseMessagingService.EXTRA_FCM_DATA_JSON)
                    val dataObj = runCatching {
                        if (!rawDataJson.isNullOrBlank()) JSONObject(rawDataJson) else JSONObject()
                    }.getOrElse { JSONObject() }
                    val detailJson = JSONObject().apply {
                        put("id", id)
                        put("title", title)
                        put("body", body)
                        put("data", dataObj)
                        put("receivedAtMillis", System.currentTimeMillis())
                    }.toString()
                    val script =
                        "window.dispatchEvent(new CustomEvent('nitro:fcm-message', { detail: $detailJson }));"
                    webView.post { webView.evaluateJavascript(script, null) }
                }
            }
        }
    }

    private val captivePortalStateListener: (String) -> Unit = { stateJson ->
        dispatchCaptivePortalStateToWeb(stateJson)
    }

    private val networkGuardStateListener: (NetworkGuardEvaluation) -> Unit = { evaluation ->
        dispatchNetworkGuardStateToWeb(evaluation.toJsonObject().toString())
        if (evaluation.authorized && ::appContainer.isInitialized) {
            appContainer.captivePortalManager.refreshCurrentWifiPortalStateAsync()
            NitroLiveConnectionService.onNetworkAuthorized(this)
            NitroLiveConnectionService.promoteToForegroundIfNeeded(this)
            dispatchPendingDeepLink()
        } else if (evaluation.status != NetworkGuardStatus.VERIFYING) {
            NitroLiveConnectionService.onNetworkUnauthorized(this)
        }
    }

    private var safeInsetTopCssPx: Int = 0
    private var safeInsetBottomCssPx: Int = 0
    private var safeInsetLeftCssPx: Int = 0
    private var safeInsetRightCssPx: Int = 0

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = pendingFilePathCallback
        pendingFilePathCallback = null
        if (callback == null) return@registerForActivityResult

        val uris = if (result.resultCode == Activity.RESULT_OK) {
            extractFileChooserUris(result.data)
        } else {
            null
        }
        callback.onReceiveValue(uris)
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        val request = pendingCameraPermissionRequest
        pendingCameraPermissionRequest = null
        if (request != null) {
            if (granted) {
                request.grant(request.resources)
            } else {
                request.deny()
            }
        }
        dispatchPermissionsStatusToWeb()
    }

    private val webMediaPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
        val request = pendingWebMediaPermissionRequest
        pendingWebMediaPermissionRequest = null
        if (request != null) {
            val grantedResources = mutableListOf<String>()
            val hasCamera = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.CAMERA
            ) == PackageManager.PERMISSION_GRANTED
            val hasAudio = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.RECORD_AUDIO
            ) == PackageManager.PERMISSION_GRANTED
            if (request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) && hasCamera) {
                grantedResources.add(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
            }
            if (request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && hasAudio) {
                grantedResources.add(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
            }
            if (grantedResources.isNotEmpty()) {
                request.grant(grantedResources.toTypedArray())
            } else {
                request.deny()
            }
        }
        dispatchPermissionsStatusToWeb()
    }

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        dispatchPermissionsStatusToWeb()
        if (granted) {
            fetchAndDispatchFcmToken()
            NitroLiveConnectionService.onSettingsChanged(
                this,
                NitroLiveNotificationPrefs.loadSettings(this)
            )
        }
        dispatchLiveNotificationStateToWeb()
    }

    private val wifiLocationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ ->
        if (::appContainer.isInitialized) {
            appContainer.networkGuardManager.recheckNow(asyncGatewayProbe = true)
        }
        dispatchPermissionsStatusToWeb()
        dispatchWifiStatusToWeb()
        dispatchNetworkGuardStateToWeb()
    }

    private val vpnConsentLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val pendingPkg = pendingFirewallPackageToBlock
        pendingFirewallPackageToBlock = null
        if (result.resultCode == Activity.RESULT_OK) {
            if (!pendingPkg.isNullOrBlank()) {
                appContainer.firewallRepository.setPackageBlocked(pendingPkg, true)
            } else {
                appContainer.firewallRepository.syncIfPermittedAndHasRules()
            }
            dispatchFirewallStateToWeb(consentCancelled = false)
        } else {
            dispatchFirewallStateToWeb(consentCancelled = true)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        pendingGoogleAuthState = savedInstanceState?.getString(KEY_PENDING_GOOGLE_AUTH_STATE)
        handleNotificationIntent(intent)
        handleGoogleAuthCallbackIntent(intent)
        applySystemBars(isLight = false)

        appContainer = (application as NitroApplication).container
        appContainer.networkGuardManager.startObserving()
        appContainer.networkGuardManager.addStateListener(networkGuardStateListener)
        appContainer.captivePortalManager.startObserving()
        appContainer.captivePortalManager.addStateListener(captivePortalStateListener)
        handleCaptivePortalIntent(intent)
        val assetLoader = NitroWebAssetHandler.createAssetLoader(this)
        NitroOtaManager.addProgressListener(otaProgressListener)
        lifecycleScope.launch(Dispatchers.IO) {
            NitroOtaManager.checkAndUpdateSilently(applicationContext)
        }

        rootContainer = FrameLayout(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(DARK_BG_COLOR)
        }

        webView = WebView(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(DARK_BG_COLOR)
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            overScrollMode = WebView.OVER_SCROLL_NEVER
            isHorizontalScrollBarEnabled = false
            isVerticalScrollBarEnabled = false
        }

        configureWebViewSettings(webView)

        nativeBridge = NitroWebBridge(
            context = this,
            container = appContainer,
            onRequestNotificationsPermission = { requestNotificationsPermissionOnUi() },
            onApplySystemBarTheme = { mode ->
                runOnUiThread {
                    val isLight = mode == "light"
                    applySystemBars(isLight)
                    val bg = if (isLight) LIGHT_BG_COLOR else DARK_BG_COLOR
                    rootContainer.setBackgroundColor(bg)
                    webView.setBackgroundColor(bg)
                }
            },
            onStartGoogleSignIn = { state, authBaseUrl ->
                startNativeGoogleSignInOrFallback(state, authBaseUrl)
            },
            onSyncGoogleCredential = { idToken, accessToken ->
                syncNativeFirebaseGoogleCredential(idToken, accessToken)
            },
            onRequestCameraPermission = { requestCameraPermissionOnUi() },
            onRequestFcmTokenRefresh = { fetchAndDispatchFcmToken() },
            onRequestWifiLocationPermission = { requestWifiLocationPermissionOnUi() },
            onRequestFirewallVpnConsent = { pkg -> requestFirewallVpnConsentOnUi(pkg) },
            onFirewallStateChanged = { dispatchFirewallStateToWeb(consentCancelled = false) },
            webViewProvider = { if (::webView.isInitialized) webView else null }
        )
        webView.addJavascriptInterface(nativeBridge, NitroWebBridge.INTERFACE_NAME)
        mikrotikBridgePlugin = MikrotikBridgePlugin(
            context = this,
            webViewProvider = { if (::webView.isInitialized) webView else null },
            preferredNetworkProvider = {
                if (::appContainer.isInitialized) appContainer.captivePortalManager.getTargetWifiNetwork() else null
            },
            networkGuardAllowedProvider = {
                if (::appContainer.isInitialized) {
                    appContainer.networkGuardManager.isAuthorizedOrAdminBypass()
                } else {
                    false
                }
            }
        )
        webView.addJavascriptInterface(mikrotikBridgePlugin, MikrotikBridgePlugin.INTERFACE_NAME)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url ?: return false
                val scheme = uri.scheme?.lowercase().orEmpty()
                val host = uri.host?.lowercase().orEmpty()

                if (host == NitroWebAssetHandler.ASSET_HOST) {
                    return false
                }
                if (isInlineAuthHost(host)) {
                    return false
                }
                if (scheme == "http" || scheme == "https" ||
                    scheme == "tel" || scheme == "sms" || scheme == "smsto" || scheme == "mailto"
                ) {
                    AndroidSystemBridge.openExternalUrl(this@MainActivity, uri.toString())
                    return true
                }
                return false
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                isWebLoaded = true
                applySafeAreaInsetsToWeb()
                dispatchNetworkGuardStateToWeb()
                dispatchPendingDeepLink()
                dispatchPendingGoogleAuthResult()
                dispatchNetworkStatusToWeb(appContainer.networkMonitorRepository.isCurrentlyConnected())
                dispatchWifiStatusToWeb()
                dispatchCaptivePortalStateToWeb()
                dispatchPermissionsStatusToWeb()
                dispatchFirewallStateToWeb(consentCancelled = false)
                dispatchNotificationSnoozeStateToWeb()
                dispatchLiveNotificationStateToWeb()
                dispatchOtaProgressToWeb()
                fetchAndDispatchFcmToken()
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: android.webkit.WebResourceError
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame) {
                    Log.w(
                        "NitroMainActivity",
                        "WebView main-frame load error (${error.errorCode}): ${error.description}"
                    )
                }
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: android.webkit.RenderProcessGoneDetail
            ): Boolean {
                Log.e(
                    "NitroMainActivity",
                    "WebView render process gone (didCrash=${detail.didCrash()}), recreating activity."
                )
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        recreate()
                    }
                }
                return true
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val requestedVideo = request.resources.any {
                        it == PermissionRequest.RESOURCE_VIDEO_CAPTURE
                    }
                    val requestedAudio = request.resources.any {
                        it == PermissionRequest.RESOURCE_AUDIO_CAPTURE
                    }
                    if (!requestedVideo && !requestedAudio) {
                        request.deny()
                        return@runOnUiThread
                    }

                    val missingPermissions = mutableListOf<String>()
                    val supportedResources = mutableListOf<String>()

                    if (requestedVideo) {
                        supportedResources.add(PermissionRequest.RESOURCE_VIDEO_CAPTURE)
                        val hasCamera = ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.CAMERA
                        ) == PackageManager.PERMISSION_GRANTED
                        if (!hasCamera) {
                            missingPermissions.add(Manifest.permission.CAMERA)
                        }
                    }

                    if (requestedAudio) {
                        supportedResources.add(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                        val hasAudio = ContextCompat.checkSelfPermission(
                            this@MainActivity,
                            Manifest.permission.RECORD_AUDIO
                        ) == PackageManager.PERMISSION_GRANTED
                        if (!hasAudio) {
                            missingPermissions.add(Manifest.permission.RECORD_AUDIO)
                        }
                    }

                    if (missingPermissions.isEmpty()) {
                        request.grant(supportedResources.toTypedArray())
                    } else {
                        pendingWebMediaPermissionRequest?.deny()
                        pendingWebMediaPermissionRequest = request
                        webMediaPermissionLauncher.launch(missingPermissions.toTypedArray())
                    }
                }
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                if (callback == null) return
                val safeOrigin = origin.orEmpty()
                val originHost = runCatching { Uri.parse(safeOrigin).host?.lowercase().orEmpty() }
                    .getOrDefault("")
                val isTrustedOrigin = originHost == NitroWebAssetHandler.ASSET_HOST
                val hasForegroundLocation = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.ACCESS_FINE_LOCATION
                ) == PackageManager.PERMISSION_GRANTED ||
                    ContextCompat.checkSelfPermission(
                        this@MainActivity,
                        Manifest.permission.ACCESS_COARSE_LOCATION
                    ) == PackageManager.PERMISSION_GRANTED
                callback.invoke(safeOrigin, isTrustedOrigin && hasForegroundLocation, false)
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams
            ): Boolean {
                pendingFilePathCallback?.onReceiveValue(null)
                pendingFilePathCallback = filePathCallback
                return try {
                    val intent = fileChooserParams.createIntent()
                    fileChooserLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    pendingFilePathCallback = null
                    filePathCallback.onReceiveValue(null)
                    false
                }
            }
        }

        rootContainer.addView(webView)
        setContentView(rootContainer)

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            val sysBars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime())
            val density = resources.displayMetrics.density.coerceAtLeast(1f)

            val isImeVisible = imeInsets.bottom > sysBars.bottom
            safeInsetTopCssPx = kotlin.math.ceil(sysBars.top / density).toInt()
            safeInsetBottomCssPx = if (isImeVisible) {
                0
            } else {
                kotlin.math.ceil(sysBars.bottom / density).toInt()
            }
            safeInsetLeftCssPx = kotlin.math.ceil(sysBars.left / density).toInt()
            safeInsetRightCssPx = kotlin.math.ceil(sysBars.right / density).toInt()

            // Keep full-bleed edge-to-edge canvas under system bars; when IME is open, pad full IME height so bottom chat stays above keyboard
            val bottomPaddingPx = if (isImeVisible) imeInsets.bottom else 0
            view.updatePadding(
                left = 0,
                top = 0,
                right = 0,
                bottom = bottomPaddingPx
            )

            applySafeAreaInsetsToWeb()
            windowInsets
        }

        registerHardwareBackHandler()
        observeNetworkChanges()
        registerFirewallReceiver()
        registerNotificationSnoozeReceiver()
        registerLiveNotificationReceiver()
        registerFcmEventsReceiver()

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState)
        } else {
            val initialUrl = if (
                pendingDeepLinkRoute == NitroNotificationHelper.ROUTE_PORTAL_LOGIN ||
                pendingDeepLinkRoute == NitroNotificationHelper.ROUTE_QUICK_LOGIN ||
                pendingDeepLinkRoute == NitroNotificationHelper.ROUTE_CONNECTION_STATUS
            ) {
                "${NitroWebAssetHandler.ENTRY_URL}?skipSplash=1"
            } else {
                NitroWebAssetHandler.ENTRY_URL
            }
            webView.loadUrl(initialUrl)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Suppress("DEPRECATION")
    private fun configureWebViewSettings(target: WebView) {
        val settings = target.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.allowFileAccessFromFileURLs = false
        settings.allowUniversalAccessFromFileURLs = false
        settings.mediaPlaybackRequiresUserGesture = false
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        settings.textZoom = 100
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.javaScriptCanOpenWindowsAutomatically = true
        settings.setGeolocationEnabled(true)

        // Prevent Android OS system dark/light theme from altering Web CSS colors, blur, or shadows
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false)
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK)) {
            WebSettingsCompat.setForceDark(settings, WebSettingsCompat.FORCE_DARK_OFF)
        }

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(target, true)
    }

    private fun registerHardwareBackHandler() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (!isWebLoaded) {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        return
                    }
                    // Respect Network Guard and mandatory full-screen ad modal, then let Web handle Back.
                    val jsCheck = """
                        (function() {
                          if (document.querySelector('[data-testid="nitro-network-guard-gate"]')) {
                            return 'BLOCKED_NETWORK_GUARD';
                          }
                          if (document.querySelector('[data-testid="mandatory-fullscreen-ad-modal"]')) {
                            return 'BLOCKED_MANDATORY_AD';
                          }
                          var ev = new CustomEvent('nitro:android-back', { cancelable: true });
                          var notCanceled = window.dispatchEvent(ev);
                          return notCanceled ? 'ALLOW_BACK' : 'CONSUMED';
                        })();
                    """.trimIndent()
                    webView.evaluateJavascript(jsCheck) { rawResult ->
                        val result = rawResult?.trim('"').orEmpty()
                        when (result) {
                            "BLOCKED_NETWORK_GUARD", "BLOCKED_MANDATORY_AD", "CONSUMED" -> Unit
                            else -> {
                                if (webView.canGoBack()) {
                                    webView.goBack()
                                } else {
                                    isEnabled = false
                                    onBackPressedDispatcher.onBackPressed()
                                }
                            }
                        }
                    }
                }
            }
        )
    }

    private fun requestNotificationsPermissionOnUi() {
        runOnUiThread {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                if (ContextCompat.checkSelfPermission(
                        this,
                        Manifest.permission.POST_NOTIFICATIONS
                    ) == PackageManager.PERMISSION_GRANTED
                ) {
                    dispatchPermissionsStatusToWeb()
                    fetchAndDispatchFcmToken()
                    return@runOnUiThread
                }
                val prefs = getSharedPreferences(PREFS_PERMISSIONS, MODE_PRIVATE)
                val alreadyRequested = prefs.getBoolean(KEY_ASKED_NOTIFICATIONS, false)
                if (alreadyRequested && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                    AndroidSystemBridge.openAppNotificationSettings(this)
                } else {
                    prefs.edit().putBoolean(KEY_ASKED_NOTIFICATIONS, true).apply()
                    notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            } else {
                AndroidSystemBridge.openAppNotificationSettings(this)
            }
        }
    }

    private fun requestCameraPermissionOnUi() {
        runOnUiThread {
            if (ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.CAMERA
                ) == PackageManager.PERMISSION_GRANTED
            ) {
                dispatchPermissionsStatusToWeb()
                return@runOnUiThread
            }
            val prefs = getSharedPreferences(PREFS_PERMISSIONS, MODE_PRIVATE)
            val alreadyRequested = prefs.getBoolean(KEY_ASKED_CAMERA, false)
            if (alreadyRequested && !shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)) {
                AndroidSystemBridge.openAppDetailsSettings(this, packageName)
            } else {
                prefs.edit().putBoolean(KEY_ASKED_CAMERA, true).apply()
                cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
            }
        }
    }

    private fun requestWifiLocationPermissionOnUi() {
        runOnUiThread {
            if (AndroidSystemBridge.hasWifiLocationPermission(this)) {
                if (::appContainer.isInitialized) {
                    appContainer.networkGuardManager.recheckNow(asyncGatewayProbe = true)
                }
                dispatchWifiStatusToWeb()
                dispatchNetworkGuardStateToWeb()
                return@runOnUiThread
            }
            val prefs = getSharedPreferences(PREFS_PERMISSIONS, MODE_PRIVATE)
            val alreadyRequested = prefs.getBoolean(KEY_ASKED_WIFI_LOCATION, false)
            val canShowRationale = shouldShowRequestPermissionRationale(
                Manifest.permission.ACCESS_FINE_LOCATION
            )
            if (alreadyRequested && !canShowRationale) {
                // Never forcibly kick the user out of the app into Android App Info settings.
                dispatchPermissionsStatusToWeb()
                dispatchWifiStatusToWeb()
                return@runOnUiThread
            }
            prefs.edit().putBoolean(KEY_ASKED_WIFI_LOCATION, true).apply()
            wifiLocationPermissionLauncher.launch(Manifest.permission.ACCESS_FINE_LOCATION)
        }
    }

    private fun requestFirewallVpnConsentOnUi(pendingPkg: String?) {
        runOnUiThread {
            val cleanPkg = pendingPkg?.trim()?.takeIf { it.isNotEmpty() }
            val prepareIntent = runCatching { VpnService.prepare(this) }.getOrNull()
            if (prepareIntent == null) {
                if (cleanPkg != null) {
                    appContainer.firewallRepository.setPackageBlocked(cleanPkg, true)
                } else {
                    appContainer.firewallRepository.syncIfPermittedAndHasRules()
                }
                dispatchFirewallStateToWeb(consentCancelled = false)
                return@runOnUiThread
            }
            pendingFirewallPackageToBlock = cleanPkg
            runCatching {
                vpnConsentLauncher.launch(prepareIntent)
            }.onFailure {
                pendingFirewallPackageToBlock = null
                dispatchFirewallStateToWeb(consentCancelled = true)
            }
        }
    }

    private fun registerFirewallReceiver() {
        if (firewallReceiverRegistered) return
        val filter = IntentFilter(NitroAppFirewallVpnService.ACTION_FIREWALL_STATE_CHANGED)
        runCatching {
            ContextCompat.registerReceiver(
                this,
                firewallStateReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            firewallReceiverRegistered = true
        }
    }

    private fun registerNotificationSnoozeReceiver() {
        if (snoozeReceiverRegistered) return
        val filter = IntentFilter(NitroNotificationActionReceiver.ACTION_SNOOZE_STATE_CHANGED)
        runCatching {
            ContextCompat.registerReceiver(
                this,
                notificationSnoozeReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            snoozeReceiverRegistered = true
        }
    }

    private fun registerLiveNotificationReceiver() {
        if (liveNotificationReceiverRegistered) return
        val filter = IntentFilter(NitroLiveConnectionService.ACTION_STATE_CHANGED)
        runCatching {
            ContextCompat.registerReceiver(
                this,
                liveNotificationStateReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            liveNotificationReceiverRegistered = true
        }
    }

    private fun registerFcmEventsReceiver() {
        if (fcmReceiverRegistered) return
        val filter = IntentFilter().apply {
            addAction(NitroFirebaseMessagingService.ACTION_FCM_TOKEN_UPDATED)
            addAction(NitroFirebaseMessagingService.ACTION_FCM_MESSAGE_RECEIVED)
        }
        runCatching {
            ContextCompat.registerReceiver(
                this,
                fcmEventsReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            fcmReceiverRegistered = true
        }
    }

    private fun dispatchLiveNotificationStateToWeb() {
        if (!isWebLoaded || !::webView.isInitialized) return
        val stateJson = NitroLiveConnectionService.buildRuntimeStateJson(this)
        val script =
            "window.dispatchEvent(new CustomEvent('nitro:live-notification-state', { detail: $stateJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun dispatchNotificationSnoozeStateToWeb(explicitUntilMillis: Long? = null) {
        if (!isWebLoaded || !::webView.isInitialized) return
        val untilMillis = explicitUntilMillis
            ?: NitroNotificationHelper.getNotificationSnoozeUntilMillis(this)
        val detailJson = JSONObject().apply {
            put("snoozeUntilMillis", untilMillis)
        }.toString()
        val script =
            "window.dispatchEvent(new CustomEvent('nitro:notification-snooze-changed', { detail: $detailJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun dispatchFirewallStateToWeb(consentCancelled: Boolean = false) {
        if (!isWebLoaded || !::webView.isInitialized) return
        val stateJson = appContainer.firewallRepository.buildStateJson(consentCancelled)
        val script = "window.dispatchEvent(new CustomEvent('nitro:firewall-changed', { detail: $stateJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun dispatchOtaProgressToWeb(preSerializedJson: String? = null) {
        if (!isWebLoaded || !::webView.isInitialized) return
        val payloadJson = preSerializedJson ?: NitroOtaManager.getProgressStateJson()
        val script = "window.dispatchEvent(new CustomEvent('nitro:ota-progress', { detail: $payloadJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun dispatchPermissionsStatusToWeb() {
        if (!isWebLoaded || !::webView.isInitialized) return
        val statusJson = AndroidSystemBridge.buildPermissionsSnapshotJson(this)
        val script = "window.dispatchEvent(new CustomEvent('nitro:permissions-updated', { detail: $statusJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun fetchAndDispatchFcmToken() {
        runCatching {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { rawToken ->
                val clean = rawToken?.trim().orEmpty()
                if (clean.length < 20) return@addOnSuccessListener
                NitroFirebaseMessagingService.saveCachedFcmToken(this, clean)
                NitroFirebaseMessagingService.syncTokenToFirestore(this, clean)
                if (isWebLoaded && ::webView.isInitialized) {
                    val detailJson = JSONObject().apply {
                        put("token", clean)
                    }.toString()
                    val script = "window.dispatchEvent(new CustomEvent('nitro:fcm-token', { detail: $detailJson }));"
                    webView.post {
                        webView.evaluateJavascript(script, null)
                    }
                }
            }
        }
    }

    private fun applySafeAreaInsetsToWeb() {
        if (!isWebLoaded || !::webView.isInitialized) return
        val script = """
            (function() {
              var root = document.documentElement;
              if (!root) return;
              root.style.setProperty('--android-safe-top', '${safeInsetTopCssPx}px');
              root.style.setProperty('--android-safe-bottom', '${safeInsetBottomCssPx}px');
              root.style.setProperty('--android-safe-left', '${safeInsetLeftCssPx}px');
              root.style.setProperty('--android-safe-right', '${safeInsetRightCssPx}px');
              window.dispatchEvent(new CustomEvent('nitro:safe-area-change', {
                detail: {
                  top: $safeInsetTopCssPx,
                  bottom: $safeInsetBottomCssPx,
                  left: $safeInsetLeftCssPx,
                  right: $safeInsetRightCssPx
                }
              }));
            })();
        """.trimIndent()
        webView.evaluateJavascript(script, null)
    }

    private fun applySystemBars(isLight: Boolean) {
        if (isLight) {
            enableEdgeToEdge(
                statusBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
                navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
            )
        } else {
            enableEdgeToEdge(
                statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
                navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
            )
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
            window.isStatusBarContrastEnforced = false
        }
    }

    private fun isInlineAuthHost(host: String): Boolean {
        if (host.isEmpty()) return false
        return host.endsWith(".firebaseapp.com") ||
            host.endsWith(".googleapis.com")
    }

    private fun isAllowedPublicOAuthOrigin(url: String): Boolean {
        val candidate = url.trim().trimEnd('/')
        if (!candidate.startsWith("https://", ignoreCase = true)) return false
        val host = runCatching { Uri.parse(candidate).host?.lowercase().orEmpty() }.getOrDefault("")
        if (host.isEmpty()) return false
        if (host == NitroWebAssetHandler.ASSET_HOST ||
            host == "localhost" ||
            host == "127.0.0.1" ||
            host.endsWith(".run.app")
        ) {
            return false
        }
        return true
    }

    private fun startNativeGoogleSignInOrFallback(state: String, authBaseUrl: String): Boolean {
        val cleanState = state.trim()
        val webClientId = runCatching {
            getString(R.string.nitro_oauth_web_client_id).trim()
        }.getOrDefault("")

        if (webClientId.isEmpty() || webClientId.contains("example", ignoreCase = true)) {
            return startGoogleSignInInCustomTab(cleanState, authBaseUrl)
        }

        pendingGoogleAuthState = cleanState
        pendingGoogleAuthResultJson = null
        isCustomTabAuthActive = false

        lifecycleScope.launch {
            try {
                val credentialManager = CredentialManager.create(this@MainActivity)
                val googleIdOption = GetGoogleIdOption.Builder()
                    .setFilterByAuthorizedAccounts(false)
                    .setServerClientId(webClientId)
                    .setAutoSelectEnabled(false)
                    .build()
                val request = GetCredentialRequest.Builder()
                    .addCredentialOption(googleIdOption)
                    .build()

                val response = credentialManager.getCredential(
                    context = this@MainActivity,
                    request = request
                )
                val credential = response.credential
                if (credential is CustomCredential &&
                    credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                ) {
                    val googleCred = GoogleIdTokenCredential.createFrom(credential.data)
                    val cleanIdToken = sanitizeOAuthToken(googleCred.idToken).orEmpty()
                    if (cleanIdToken.isNotEmpty()) {
                        pendingGoogleAuthState = null
                        isCustomTabAuthActive = false
                        syncNativeFirebaseGoogleCredential(cleanIdToken, "")
                        pendingGoogleAuthResultJson = JSONObject().apply {
                            put("ok", true)
                            put("cancelled", false)
                            put("error", "")
                            put("state", cleanState)
                            put("idToken", cleanIdToken)
                            put("accessToken", "")
                            put("method", "credential_manager")
                        }.toString()
                        dispatchPendingGoogleAuthResult()
                        return@launch
                    }
                }
                // Fallback if token was unexpectedly empty
                startGoogleSignInInCustomTab(cleanState, authBaseUrl)
            } catch (_: GetCredentialCancellationException) {
                pendingGoogleAuthState = null
                isCustomTabAuthActive = false
                pendingGoogleAuthResultJson = JSONObject().apply {
                    put("ok", false)
                    put("cancelled", true)
                    put("error", "تم إلغاء تسجيل الدخول بحساب Google")
                    put("state", cleanState)
                }.toString()
                dispatchPendingGoogleAuthResult()
            } catch (_: Throwable) {
                // Gracefully fall back to Custom Tabs OAuth bridge when Play Services,
                // SHA-1 registration, or device Credential Manager is unavailable.
                startGoogleSignInInCustomTab(cleanState, authBaseUrl)
            }
        }
        return true
    }

    private fun startGoogleSignInInCustomTab(state: String, authBaseUrl: String): Boolean {
        val cleanState = state.trim()
        val resolvedBase = listOf(
            authBaseUrl,
            BuildConfig.NITRO_PUBLIC_APP_URL,
            BuildConfig.NITRO_API_BASE_URL,
            PERMANENT_PUBLIC_APP_URL
        ).firstOrNull { isAllowedPublicOAuthOrigin(it) }
            ?.trim()
            ?.trimEnd('/')
            ?: PERMANENT_PUBLIC_APP_URL

        val targetUri = Uri.parse(resolvedBase)
            .buildUpon()
            .appendQueryParameter("nitro_android_oauth", "1")
            .appendQueryParameter("state", cleanState)
            .build()

        pendingGoogleAuthState = cleanState
        pendingGoogleAuthResultJson = null
        isCustomTabAuthActive = true
        customTabLaunchedAtMillis = System.currentTimeMillis()

        runOnUiThread {
            try {
                val customTabsIntent = CustomTabsIntent.Builder()
                    .setShowTitle(true)
                    .build()
                customTabsIntent.launchUrl(this, targetUri)
            } catch (_: Exception) {
                runCatching {
                    val fallbackIntent = Intent(Intent.ACTION_VIEW, targetUri).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(fallbackIntent)
                }.onFailure {
                    pendingGoogleAuthState = null
                    isCustomTabAuthActive = false
                    pendingGoogleAuthResultJson = JSONObject().apply {
                        put("ok", false)
                        put("state", cleanState)
                        put("error", "تعذر فتح متصفح Chrome لتسجيل الدخول عبر Google.")
                    }.toString()
                    dispatchPendingGoogleAuthResult()
                }
            }
        }
        return true
    }

    private fun sanitizeOAuthToken(raw: String?): String? {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.isEmpty()) return null
        if (trimmed.equals("null", ignoreCase = true) ||
            trimmed.equals("undefined", ignoreCase = true)
        ) {
            return null
        }
        return trimmed
    }

    private fun syncNativeFirebaseGoogleCredential(idToken: String, accessToken: String) {
        val cleanIdToken = sanitizeOAuthToken(idToken)
        val cleanAccessToken = sanitizeOAuthToken(accessToken)
        if (cleanIdToken == null && cleanAccessToken == null) return

        runCatching {
            val credential = GoogleAuthProvider.getCredential(cleanIdToken, cleanAccessToken)
            FirebaseAuth.getInstance().signInWithCredential(credential)
        }
    }

    private fun handleGoogleAuthCallbackIntent(intent: Intent?) {
        val uri = intent?.data ?: return
        if (!uri.scheme.equals(AUTH_CALLBACK_SCHEME, ignoreCase = true) ||
            !uri.host.equals(AUTH_CALLBACK_HOST, ignoreCase = true)
        ) {
            return
        }

        val rawFragment = uri.encodedFragment.orEmpty()
        val paramsUri = if (rawFragment.isNotBlank()) {
            Uri.parse("https://callback.local/?$rawFragment")
        } else {
            uri
        }

        val state = paramsUri.getQueryParameter("state").orEmpty().trim()
        val cancelledParam = paramsUri.getQueryParameter("cancelled") == "1"
        val errorMsg = paramsUri.getQueryParameter("error").orEmpty().trim()
        val idToken = sanitizeOAuthToken(paramsUri.getQueryParameter("id_token")).orEmpty()
        val accessToken = sanitizeOAuthToken(paramsUri.getQueryParameter("access_token")).orEmpty()

        pendingGoogleAuthState = null
        isCustomTabAuthActive = false

        val hasToken = idToken.isNotEmpty() || accessToken.isNotEmpty()
        val cancelled = cancelledParam || (!hasToken && errorMsg.isEmpty())
        val ok = !cancelled && errorMsg.isEmpty() && hasToken
        if (ok) {
            syncNativeFirebaseGoogleCredential(idToken, accessToken)
        }

        pendingGoogleAuthResultJson = JSONObject().apply {
            put("ok", ok)
            put("cancelled", cancelled)
            put("error", if (cancelled && errorMsg.isEmpty()) "تم إلغاء تسجيل الدخول بحساب Google" else errorMsg)
            put("state", state)
            put("idToken", idToken)
            put("accessToken", accessToken)
            put("method", "custom_tabs")
        }.toString()

        dispatchPendingGoogleAuthResult()
    }

    private fun dispatchPendingGoogleAuthResult() {
        if (!isWebLoaded || !::webView.isInitialized) return
        val detailJson = pendingGoogleAuthResultJson ?: return
        pendingGoogleAuthResultJson = null
        val script = "window.dispatchEvent(new CustomEvent('nitro:android-google-auth', { detail: $detailJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun observeNetworkChanges() {
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch {
                    appContainer.networkMonitorRepository.isOnlineFlow.collect { isOnline ->
                        dispatchNetworkStatusToWeb(isOnline)
                    }
                }
                launch {
                    appContainer.networkMonitorRepository.wifiStateFlow.collect { snapshot ->
                        dispatchWifiStatusToWeb(snapshot.toJsonObject().toString())
                        if (snapshot.wifiConnected && snapshot.permissionGranted &&
                            (snapshot.lat == null || snapshot.lng == null)
                        ) {
                            AndroidSystemBridge.requestFreshForegroundLocationAsync(
                                this@MainActivity
                            ) {
                                dispatchWifiStatusToWeb()
                            }
                        }
                    }
                }
            }
        }
    }

    private fun dispatchNetworkStatusToWeb(isOnline: Boolean) {
        if (!isWebLoaded || !::webView.isInitialized) return
        val detailJson = JSONObject().apply {
            put("online", isOnline)
        }.toString()
        val script = "window.dispatchEvent(new CustomEvent('nitro:network-change', { detail: $detailJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun dispatchWifiStatusToWeb(explicitJson: String? = null) {
        if (!isWebLoaded || !::webView.isInitialized) return
        val detailJson = explicitJson ?: appContainer.networkMonitorRepository.getCurrentWifiSnapshotJson()
        val script = "window.dispatchEvent(new CustomEvent('nitro:wifi-change', { detail: $detailJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
        if (explicitJson == null) {
            val parsed = runCatching { JSONObject(detailJson) }.getOrNull()
            if (parsed != null &&
                parsed.optBoolean("wifiConnected", false) &&
                parsed.optBoolean("permissionGranted", false) &&
                (parsed.isNull("lat") || parsed.isNull("lng"))
            ) {
                AndroidSystemBridge.requestFreshForegroundLocationAsync(this) {
                    dispatchWifiStatusToWeb(
                        appContainer.networkMonitorRepository.getCurrentWifiSnapshotJson()
                    )
                }
            }
        }
    }

    private fun dispatchCaptivePortalStateToWeb(explicitJson: String? = null) {
        if (!isWebLoaded || !::webView.isInitialized || !::appContainer.isInitialized) return
        val detailJson = explicitJson ?: appContainer.captivePortalManager.buildStateJson()
        val script = "window.dispatchEvent(new CustomEvent('nitro:captive-portal-state', { detail: $detailJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun dispatchNetworkGuardStateToWeb(explicitJson: String? = null) {
        if (!isWebLoaded || !::webView.isInitialized || !::appContainer.isInitialized) return
        val detailJson = explicitJson ?: appContainer.networkGuardManager.buildStateJson()
        val script = "window.dispatchEvent(new CustomEvent('nitro:network-guard-state', { detail: $detailJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun dispatchAppResumeToWeb() {
        if (!isWebLoaded || !::webView.isInitialized) return
        val detailJson = JSONObject().apply {
            put("timestampMillis", System.currentTimeMillis())
        }.toString()
        val script = "window.dispatchEvent(new CustomEvent('nitro:app-resume', { detail: $detailJson }));"
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    private fun extractFileChooserUris(data: Intent?): Array<Uri>? {
        if (data == null) return null
        val clipData = data.clipData
        if (clipData != null && clipData.itemCount > 0) {
            val result = ArrayList<Uri>(clipData.itemCount)
            for (i in 0 until clipData.itemCount) {
                clipData.getItemAt(i)?.uri?.let { result.add(it) }
            }
            if (result.isNotEmpty()) return result.toTypedArray()
        }
        val singleUri = data.data
        return if (singleUri != null) arrayOf(singleUri) else null
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleNotificationIntent(intent)
        handleCaptivePortalIntent(intent)
        handleGoogleAuthCallbackIntent(intent)
        dispatchPendingDeepLink()
        dispatchCaptivePortalStateToWeb()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (!pendingGoogleAuthState.isNullOrEmpty()) {
            outState.putString(KEY_PENDING_GOOGLE_AUTH_STATE, pendingGoogleAuthState)
        }
        if (::webView.isInitialized) {
            webView.saveState(outState)
        }
    }

    override fun onResume() {
        super.onResume()
        if (::appContainer.isInitialized) {
            appContainer.networkGuardManager.recheckNow(
                asyncGatewayProbe = true,
                silentIfAlreadyAuthorized = true
            )
            appContainer.captivePortalManager.refreshCurrentWifiPortalStateAsync()
        }
        NitroLiveConnectionService.promoteToForegroundIfNeeded(this)
        if (::webView.isInitialized) {
            webView.onResume()
            dispatchNetworkGuardStateToWeb()
            dispatchPermissionsStatusToWeb()
            dispatchFirewallStateToWeb(consentCancelled = false)
            dispatchNotificationSnoozeStateToWeb()
            dispatchLiveNotificationStateToWeb()
            dispatchNetworkStatusToWeb(appContainer.networkMonitorRepository.isCurrentlyConnected())
            dispatchWifiStatusToWeb()
            dispatchCaptivePortalStateToWeb()
            dispatchAppResumeToWeb()
            dispatchPendingDeepLink()
            val expectedState = pendingGoogleAuthState
            val elapsedSinceLaunch = System.currentTimeMillis() - customTabLaunchedAtMillis
            if (isCustomTabAuthActive &&
                !expectedState.isNullOrEmpty() &&
                elapsedSinceLaunch >= 600L
            ) {
                webView.postDelayed({
                    if (isCustomTabAuthActive &&
                        pendingGoogleAuthState == expectedState &&
                        pendingGoogleAuthResultJson == null
                    ) {
                        pendingGoogleAuthState = null
                        isCustomTabAuthActive = false
                        pendingGoogleAuthResultJson = JSONObject().apply {
                            put("ok", false)
                            put("cancelled", true)
                            put("state", expectedState)
                        }.toString()
                        dispatchPendingGoogleAuthResult()
                    }
                }, 1800L)
            }
        }
    }

    override fun onPause() {
        runCatching { CookieManager.getInstance().flush() }
        if (::webView.isInitialized) {
            webView.onPause()
        }
        super.onPause()
    }

    override fun onStop() {
        runCatching { CookieManager.getInstance().flush() }
        super.onStop()
    }

    override fun onDestroy() {
        if (firewallReceiverRegistered) {
            runCatching { unregisterReceiver(firewallStateReceiver) }
            firewallReceiverRegistered = false
        }
        if (snoozeReceiverRegistered) {
            runCatching { unregisterReceiver(notificationSnoozeReceiver) }
            snoozeReceiverRegistered = false
        }
        if (liveNotificationReceiverRegistered) {
            runCatching { unregisterReceiver(liveNotificationStateReceiver) }
            liveNotificationReceiverRegistered = false
        }
        if (fcmReceiverRegistered) {
            runCatching { unregisterReceiver(fcmEventsReceiver) }
            fcmReceiverRegistered = false
        }
        NitroOtaManager.removeProgressListener(otaProgressListener)
        if (::appContainer.isInitialized) {
            appContainer.networkGuardManager.removeStateListener(networkGuardStateListener)
            appContainer.captivePortalManager.removeStateListener(captivePortalStateListener)
        }
        pendingFirewallPackageToBlock = null
        pendingFilePathCallback?.onReceiveValue(null)
        pendingFilePathCallback = null
        pendingCameraPermissionRequest?.deny()
        pendingCameraPermissionRequest = null
        if (::nativeBridge.isInitialized) {
            nativeBridge.destroy()
        }
        if (::mikrotikBridgePlugin.isInitialized) {
            mikrotikBridgePlugin.destroy()
        }
        if (::webView.isInitialized) {
            webView.removeJavascriptInterface(NitroWebBridge.INTERFACE_NAME)
            webView.removeJavascriptInterface(MikrotikBridgePlugin.INTERFACE_NAME)
            rootContainer.removeView(webView)
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun handleCaptivePortalIntent(intent: Intent?) {
        if (intent == null || !::appContainer.isInitialized) return
        val uri = intent.data
        val isSystemPortalSignIn = intent.action == ConnectivityManager.ACTION_CAPTIVE_PORTAL_SIGN_IN
        val isPortalUri = uri != null &&
            uri.scheme.equals(AUTH_CALLBACK_SCHEME, ignoreCase = true) &&
            uri.host.equals(PORTAL_LOGIN_HOST, ignoreCase = true)
        val openRouteExtra = intent.getStringExtra(NitroNotificationHelper.EXTRA_OPEN_ROUTE)
        val isPortalNotification = openRouteExtra == NitroNotificationHelper.ROUTE_PORTAL_LOGIN

        if (!isSystemPortalSignIn && !isPortalUri && !isPortalNotification) {
            return
        }

        val targetNetwork = getParcelableExtraCompat(
            intent,
            ConnectivityManager.EXTRA_NETWORK,
            Network::class.java
        )
        val captivePortal = getParcelableExtraCompat(
            intent,
            ConnectivityManager.EXTRA_CAPTIVE_PORTAL,
            CaptivePortal::class.java
        )
        val gatewayHint = intent.getStringExtra(NitroNotificationHelper.EXTRA_CAPTIVE_GATEWAY_IP)
            ?: uri?.getQueryParameter("gateway")

        appContainer.captivePortalManager.attachIncomingPortalIntent(
            network = targetNetwork,
            captivePortal = captivePortal,
            gatewayHint = gatewayHint
        )

        pendingDeepLinkRoute = NitroNotificationHelper.ROUTE_PORTAL_LOGIN
        pendingDeepLinkAlertType = "captive_portal"
        pendingDeepLinkPackage = ""
    }

    @Suppress("DEPRECATION")
    private fun <T> getParcelableExtraCompat(intent: Intent, key: String, clazz: Class<T>): T? {
        return runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(key, clazz)
            } else {
                intent.getParcelableExtra(key) as? T
            }
        }.getOrNull()
    }

    private fun handleNotificationIntent(intent: Intent?) {
        val notifId = intent?.getIntExtra(NitroNotificationHelper.EXTRA_NOTIFICATION_ID, -1) ?: -1
        if (notifId > 0 && notifId != NitroNotificationHelper.NOTIFICATION_ID_LIVE_CONNECTION) {
            runCatching {
                NotificationManagerCompat.from(this).cancel(notifId)
            }
        }
        val route = intent?.getStringExtra(NitroNotificationHelper.EXTRA_OPEN_ROUTE)
            ?.takeIf { it.isNotBlank() }
            ?: intent?.getStringExtra("targetRoute")?.takeIf { it.isNotBlank() }
            ?: intent?.getStringExtra("route")?.takeIf { it.isNotBlank() }
        val pkg = intent?.getStringExtra(NitroNotificationHelper.EXTRA_OPEN_APP_PACKAGE)
            ?.takeIf { it.isNotBlank() }
            ?: intent?.getStringExtra("packageName")?.takeIf { it.isNotBlank() }
        val alertType = intent?.getStringExtra(NitroNotificationHelper.EXTRA_ALERT_TYPE)
            ?.takeIf { it.isNotBlank() }
            ?: intent?.getStringExtra("alertType")?.takeIf { it.isNotBlank() }
            ?: intent?.getStringExtra("type")?.takeIf { it.isNotBlank() }
        if (!route.isNullOrBlank()) {
            pendingDeepLinkRoute = route
        }
        if (!pkg.isNullOrBlank()) {
            pendingDeepLinkPackage = pkg
        }
        if (!alertType.isNullOrBlank()) {
            pendingDeepLinkAlertType = alertType
        }
    }

    private fun dispatchPendingDeepLink() {
        if (!isWebLoaded || !::webView.isInitialized) return
        val route = pendingDeepLinkRoute ?: return
        val pkg = pendingDeepLinkPackage.orEmpty()
        val alertType = pendingDeepLinkAlertType.orEmpty()
        pendingDeepLinkRoute = null
        pendingDeepLinkPackage = null
        pendingDeepLinkAlertType = null

        val detailJson = JSONObject().apply {
            put("route", route)
            put("packageName", pkg)
            put("alertType", alertType)
        }.toString()
        val script = """
            (function() {
              var detail = $detailJson;
              window.__NITRO_PENDING_DEEP_LINK__ = detail;
              window.dispatchEvent(new CustomEvent('nitro:deep-link', { detail: detail }));
            })();
        """.trimIndent()
        webView.post {
            webView.evaluateJavascript(script, null)
        }
    }

    companion object {
        private val DARK_BG_COLOR = Color.parseColor("#050712")
        private val LIGHT_BG_COLOR = Color.parseColor("#F3F5FC")
        private const val PERMANENT_PUBLIC_APP_URL = "https://nitronet.tronlovevip.workers.dev"
        private const val AUTH_CALLBACK_SCHEME = "nitrohotspot"
        private const val AUTH_CALLBACK_HOST = "auth-callback"
        private const val PORTAL_LOGIN_HOST = "portal-login"
        private const val KEY_PENDING_GOOGLE_AUTH_STATE = "pending_google_auth_state"
        private const val PREFS_PERMISSIONS = "nitro_runtime_permissions_prefs"
        private const val KEY_ASKED_NOTIFICATIONS = "asked_post_notifications"
        private const val KEY_ASKED_CAMERA = "asked_camera"
        private const val KEY_ASKED_WIFI_LOCATION = "asked_wifi_location"
    }
}
