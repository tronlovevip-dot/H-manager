package com.nitro.hotspot.data.repository

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.VpnService
import com.nitro.hotspot.data.local.BlockedAppDao
import com.nitro.hotspot.data.local.BlockedAppEntity
import com.nitro.hotspot.firewall.NitroAppFirewallVpnService
import com.nitro.hotspot.utils.AndroidSystemBridge
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject

class FirewallRepository(
    private val context: Context,
    private val blockedAppDao: BlockedAppDao
) {
    private val appContext = context.applicationContext
    private val packageManager = appContext.packageManager

    enum class ToggleOutcome {
        BLOCKED,
        UNBLOCKED,
        NEEDS_VPN_CONSENT,
        INVALID_PACKAGE
    }

    fun hasVpnPermission(): Boolean {
        return runCatching { VpnService.prepare(appContext) == null }.getOrDefault(false)
    }

    fun isPackageBlockable(packageName: String): Boolean {
        val clean = packageName.trim()
        if (clean.isEmpty() || clean.contains(' ') || clean.length > 160) return false
        if (clean == appContext.packageName) return false
        if (VIRTUAL_SYSTEM_PACKAGES.contains(clean) || clean.startsWith("uid.")) return false
        return runCatching {
            packageManager.getPackageInfo(clean, 0)
            true
        }.getOrDefault(false)
    }

    fun filterValidInstalledPackages(packages: List<String>): List<String> {
        return packages
            .map { it.trim() }
            .filter { isPackageBlockable(it) }
            .distinct()
            .sorted()
    }

    fun getBlockedPackages(): List<String> = runBlocking {
        val stored = blockedAppDao.getBlockedPackageNames()
        val valid = filterValidInstalledPackages(stored)
        // Clean up uninstalled/invalid entries silently so state stays truthful
        val validSet = valid.toSet()
        stored.filterNot { validSet.contains(it) }.forEach { stale ->
            runCatching { blockedAppDao.unblockApp(stale) }
        }
        valid
    }

    fun setPackageBlocked(packageName: String, blocked: Boolean): ToggleOutcome {
        val cleanPkg = packageName.trim()
        if (!blocked) {
            runBlocking {
                blockedAppDao.unblockApp(cleanPkg)
            }
            val remaining = getBlockedPackages()
            if (remaining.isEmpty()) {
                NitroAppFirewallVpnService.stop(appContext)
            } else if (hasVpnPermission()) {
                NitroAppFirewallVpnService.sync(appContext)
            }
            return ToggleOutcome.UNBLOCKED
        }

        if (!isPackageBlockable(cleanPkg)) {
            return ToggleOutcome.INVALID_PACKAGE
        }

        if (!hasVpnPermission()) {
            return ToggleOutcome.NEEDS_VPN_CONSENT
        }

        val appLabel = resolveAppLabel(cleanPkg)
        runBlocking {
            blockedAppDao.blockApp(
                BlockedAppEntity(
                    packageName = cleanPkg,
                    appName = appLabel,
                    blockedAtMillis = System.currentTimeMillis()
                )
            )
        }
        NitroAppFirewallVpnService.sync(appContext)
        return ToggleOutcome.BLOCKED
    }

    fun stopFirewallAndClearAll(): Boolean {
        runBlocking {
            blockedAppDao.unblockAll()
        }
        NitroAppFirewallVpnService.stop(appContext)
        return true
    }

    fun syncIfPermittedAndHasRules(): Boolean {
        val blocked = getBlockedPackages()
        if (blocked.isEmpty()) {
            NitroAppFirewallVpnService.stop(appContext)
            return false
        }
        if (!hasVpnPermission()) {
            return false
        }
        NitroAppFirewallVpnService.sync(appContext)
        return true
    }

    fun buildStateJson(consentCancelled: Boolean = false): String {
        val blocked = getBlockedPackages()
        val vpnPermissionGranted = hasVpnPermission()
        val vpnActive = NitroAppFirewallVpnService.isRunning && vpnPermissionGranted && blocked.isNotEmpty()
        val anotherVpnActive = AndroidSystemBridge.isThirdPartyVpnActive(appContext, vpnActive)
        val restrictBgStatus = AndroidSystemBridge.getRestrictBackgroundStatusCompat(appContext)

        val blockedArray = JSONArray()
        blocked.forEach { blockedArray.put(it) }

        return JSONObject().apply {
            put("supported", true)
            put("vpnPermissionGranted", vpnPermissionGranted)
            put("vpnActive", vpnActive)
            put("anotherVpnActive", anotherVpnActive)
            put("blockedPackages", blockedArray)
            put("blockedCount", blocked.size)
            put("lastUpdatedMillis", System.currentTimeMillis())
            put("osBackgroundRestrictionSupported", true)
            put("restrictBackgroundStatus", restrictBgStatus)
            put("consentCancelled", consentCancelled)
        }.toString()
    }

    fun prepareVpnIntent(): Intent? {
        return runCatching { VpnService.prepare(appContext) }.getOrNull()
    }

    private fun resolveAppLabel(packageName: String): String {
        return runCatching {
            val info = packageManager.getApplicationInfo(packageName, 0)
            packageManager.getApplicationLabel(info).toString().ifBlank { packageName }
        }.getOrDefault(packageName)
    }

    companion object {
        private val VIRTUAL_SYSTEM_PACKAGES = setOf(
            "android",
            "android.tethering",
            "android.removed",
            "unknown.package"
        )
    }
}
