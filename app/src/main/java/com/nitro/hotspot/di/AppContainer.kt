package com.nitro.hotspot.di

import android.content.Context
import com.nitro.hotspot.data.local.NitroDatabase
import com.nitro.hotspot.data.media.AdMediaCacheManager
import com.nitro.hotspot.data.repository.AdRepository
import com.nitro.hotspot.data.repository.AdminRepository
import com.nitro.hotspot.data.repository.AppDataUsageRepository
import com.nitro.hotspot.data.repository.AuthRepository
import com.nitro.hotspot.data.repository.DatabaseControlRepository
import com.nitro.hotspot.data.repository.FirewallRepository
import com.nitro.hotspot.data.repository.HotspotRepository
import com.nitro.hotspot.data.repository.HybridSyncRepository
import com.nitro.hotspot.data.repository.LuckGameRepository
import com.nitro.hotspot.data.repository.MikrotikUsageRepository
import com.nitro.hotspot.data.repository.NetworkMonitorRepository
import com.nitro.hotspot.data.repository.SpeedTestRepository
import com.nitro.hotspot.data.repository.SupportChatRepository
import com.nitro.hotspot.data.repository.UsageSessionRepository
import com.nitro.hotspot.data.repository.VoucherVaultRepository
import com.nitro.hotspot.network.NitroCaptivePortalManager
import com.nitro.hotspot.network.NitroNetworkGuardManager

class AppContainer(context: Context) {
    val appContext: Context = context.applicationContext
    val database: NitroDatabase = NitroDatabase.getInstance(appContext)
    val networkMonitorRepository: NetworkMonitorRepository = NetworkMonitorRepository(appContext)
    val networkGuardManager: NitroNetworkGuardManager = NitroNetworkGuardManager(appContext)
    val captivePortalManager: NitroCaptivePortalManager = NitroCaptivePortalManager(
        context = appContext,
        isNetworkAuthorizedProvider = { networkGuardManager.isAuthorizedNow() }
    )

    val authRepository: AuthRepository = AuthRepository(
        appContext,
        database.userCacheDao(),
        database.nitroLocalSyncDao()
    )

    val voucherVaultRepository: VoucherVaultRepository = VoucherVaultRepository(
        appContext,
        database.voucherVaultDao()
    )

    val mikrotikUsageRepository: MikrotikUsageRepository = MikrotikUsageRepository(
        appContext,
        database.dailyUsageDao(),
        voucherVaultRepository,
        database.nitroLocalSyncDao()
    )

    val hybridSyncRepository: HybridSyncRepository by lazy {
        HybridSyncRepository(
            appContext,
            database.nitroLocalSyncDao(),
            database.dailyUsageDao(),
            authRepository,
            networkMonitorRepository,
            voucherVaultRepository
        )
    }

    val databaseControlRepository: DatabaseControlRepository by lazy {
        DatabaseControlRepository(
            appContext,
            database,
            hybridSyncRepository
        )
    }

    init {
        authRepository.attachHybridSyncLazy { hybridSyncRepository }
        mikrotikUsageRepository.attachHybridSyncLazy { hybridSyncRepository }
    }

    val firewallRepository: FirewallRepository = FirewallRepository(
        appContext,
        database.blockedAppDao()
    )

    val appDataUsageRepository: AppDataUsageRepository = AppDataUsageRepository(
        appContext,
        database.usageSessionDao(),
        database.blockedAppDao()
    )

    val usageSessionRepository: UsageSessionRepository = UsageSessionRepository(
        database.usageSessionDao(),
        appDataUsageRepository
    )

    val adminRepository: AdminRepository by lazy {
        AdminRepository(
            appContext,
            database.nitroLocalSyncDao(),
            authRepository,
            hybridSyncRepository
        )
    }

    val hotspotRepository: HotspotRepository by lazy {
        HotspotRepository(appContext)
    }

    val speedTestRepository: SpeedTestRepository by lazy {
        SpeedTestRepository()
    }

    val luckGameRepository: LuckGameRepository by lazy {
        LuckGameRepository(
            appContext,
            voucherVaultRepository,
            authRepository,
            database.nitroLocalSyncDao(),
            hybridSyncRepository,
            hotspotRepository
        )
    }

    val supportChatRepository: SupportChatRepository by lazy {
        SupportChatRepository(
            appContext,
            database.nitroLocalSyncDao(),
            authRepository,
            hybridSyncRepository
        )
    }

    val adMediaCacheManager: AdMediaCacheManager by lazy {
        AdMediaCacheManager(appContext)
    }

    val adRepository: AdRepository by lazy {
        AdRepository(
            appContext,
            database.nitroLocalSyncDao()
        )
    }
}
