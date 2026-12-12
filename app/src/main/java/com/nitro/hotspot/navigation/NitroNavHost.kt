package com.nitro.hotspot.navigation

import androidx.compose.runtime.Composable
import androidx.navigation.NavHostController
import androidx.navigation.compose.rememberNavController
import com.nitro.hotspot.di.AppContainer

@Composable
fun NitroNavHost(
    container: AppContainer,
    navController: NavHostController = rememberNavController(),
    deepLinkRoute: String? = null,
    deepLinkAppPackage: String? = null,
    onConsumeDeepLink: () -> Unit = {}
) {
    AppNavGraph(
        container = container,
        navController = navController,
        deepLinkRoute = deepLinkRoute,
        deepLinkAppPackage = deepLinkAppPackage,
        onConsumeDeepLink = onConsumeDeepLink
    )
}
