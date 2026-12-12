package com.nitro.hotspot

import android.app.Application
import com.google.firebase.FirebaseApp
import com.nitro.hotspot.alerts.NitroNotificationHelper
import com.nitro.hotspot.alerts.UsageAlertWorker
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.workers.OfflineSyncWorker

class NitroApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        if (FirebaseApp.getApps(this).isEmpty()) {
            FirebaseApp.initializeApp(this)
        }
        container = AppContainer(this)
        NitroNotificationHelper.ensureChannels(this)
        UsageAlertWorker.schedulePeriodic(this, enabled = true)
        OfflineSyncWorker.scheduleWhenConnected(this)
    }
}
