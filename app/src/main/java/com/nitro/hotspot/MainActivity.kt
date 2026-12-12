package com.nitro.hotspot

import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.nitro.hotspot.alerts.NitroNotificationHelper
import com.nitro.hotspot.navigation.NitroNavHost
import com.nitro.hotspot.ui.theme.NitroTheme
import com.nitro.hotspot.viewmodel.MainViewModel

class MainActivity : ComponentActivity() {

    private var deepLinkRouteState by mutableStateOf<String?>(null)
    private var deepLinkPackageState by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleNotificationIntent(intent)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.BLACK),
            navigationBarStyle = SystemBarStyle.dark(Color.parseColor("#070B14"))
        )

        val appContainer = (application as NitroApplication).container

        setContent {
            val mainViewModel: MainViewModel = viewModel(
                factory = MainViewModel.provideFactory(appContainer)
            )
            val themeMode by mainViewModel.themeMode.collectAsStateWithLifecycle()

            NitroTheme(themeMode = themeMode) {
                NitroNavHost(
                    container = appContainer,
                    deepLinkRoute = deepLinkRouteState,
                    deepLinkAppPackage = deepLinkPackageState,
                    onConsumeDeepLink = {
                        deepLinkRouteState = null
                        deepLinkPackageState = null
                    }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleNotificationIntent(intent)
    }

    private fun handleNotificationIntent(intent: Intent?) {
        val route = intent?.getStringExtra(NitroNotificationHelper.EXTRA_OPEN_ROUTE)
        val pkg = intent?.getStringExtra(NitroNotificationHelper.EXTRA_OPEN_APP_PACKAGE)
        if (!route.isNullOrBlank()) {
            deepLinkRouteState = route
        }
        if (!pkg.isNullOrBlank()) {
            deepLinkPackageState = pkg
        }
    }
}
