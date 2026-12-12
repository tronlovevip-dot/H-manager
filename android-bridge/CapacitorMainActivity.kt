package com.nitro.hotspot

import android.os.Bundle
import com.getcapacitor.BridgeActivity
import com.nitro.hotspot.plugins.WifiUsagePlugin

/**
 * Reference Capacitor `MainActivity.kt` for the exported Android project
 * (`android/app/src/main/java/<your-package>/MainActivity.kt`).
 *
 * Registers `WifiUsagePlugin` before `super.onCreate(savedInstanceState)` so
 * `registerPlugin('WifiUsage')` is immediately available to the WebView.
 */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(WifiUsagePlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
