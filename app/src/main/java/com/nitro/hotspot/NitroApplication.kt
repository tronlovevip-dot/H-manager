package com.nitro.hotspot

import android.app.Application
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreSettings
import com.google.firebase.firestore.PersistentCacheSettings
import com.nitro.hotspot.alerts.NitroNotificationHelper
import com.nitro.hotspot.alerts.UsageAlertWorker
import com.nitro.hotspot.di.AppContainer
import com.nitro.hotspot.workers.OfflineSyncWorker

class NitroApplication : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        val app = ensureUnifiedFirebaseApp()
        configureFirestorePersistence(app)
        container = AppContainer(this)
        NitroNotificationHelper.ensureChannels(this)
        container.captivePortalManager.startObserving()
        UsageAlertWorker.schedulePeriodic(this, enabled = true)
        // WebView relaySyncService + Firestore offline persistence handle cloud sync; cancel legacy duplicate worker.
        OfflineSyncWorker.cancelScheduled(this)
    }

    private fun ensureUnifiedFirebaseApp(): FirebaseApp {
        val existing = FirebaseApp.getApps(this)
        if (existing.isNotEmpty()) {
            return existing.first()
        }
        val projectId = getString(R.string.nitro_firebase_project_id).trim()
        val apiKey = getString(R.string.nitro_firebase_api_key).trim()
        val appId = getString(R.string.nitro_firebase_app_id).trim()
        val storageBucket = getString(R.string.nitro_firebase_storage_bucket).trim()
        val senderId = getString(R.string.nitro_firebase_messaging_sender_id).trim()
        val databaseUrl = getString(R.string.nitro_firebase_database_url).trim()

        return if (projectId.isNotEmpty() && apiKey.isNotEmpty() && appId.isNotEmpty()) {
            val builder = FirebaseOptions.Builder()
                .setProjectId(projectId)
                .setApiKey(apiKey)
                .setApplicationId(appId)
                .setStorageBucket(storageBucket)
                .setGcmSenderId(senderId)
            if (databaseUrl.isNotEmpty()) {
                builder.setDatabaseUrl(databaseUrl)
            }
            FirebaseApp.initializeApp(this, builder.build())
        } else {
            FirebaseApp.initializeApp(this)!!
        }
    }

    private fun configureFirestorePersistence(app: FirebaseApp) {
        runCatching {
            val dbId = getString(R.string.nitro_firestore_database_id).trim()
            val db = if (dbId.isNotEmpty() && dbId != "(default)") {
                FirebaseFirestore.getInstance(app, dbId)
            } else {
                FirebaseFirestore.getInstance(app)
            }
            val cacheSettings = PersistentCacheSettings.newBuilder()
                .setSizeBytes(FirebaseFirestoreSettings.CACHE_SIZE_UNLIMITED)
                .build()
            db.firestoreSettings = FirebaseFirestoreSettings.Builder()
                .setLocalCacheSettings(cacheSettings)
                .build()
        }
    }
}
