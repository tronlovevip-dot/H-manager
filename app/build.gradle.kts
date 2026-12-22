import java.io.File
import java.util.Base64

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.google.services)
    alias(libs.plugins.ksp)
}

android {
    namespace = "com.nitro.hotspot"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.nitro.hotspot.dnaoop"
        minSdk = 24
        targetSdk = 35
        val dynamicVersionCode = (project.findProperty("NITRO_VERSION_CODE") as? String)
            ?.trim()
            ?.toIntOrNull()
            ?: System.getenv("NITRO_VERSION_CODE")?.trim()?.toIntOrNull()
            ?: 2
        val dynamicVersionName = (project.findProperty("NITRO_VERSION_NAME") as? String)
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?: System.getenv("NITRO_VERSION_NAME")?.trim()?.takeIf { it.isNotEmpty() }
            ?: "1.0.$dynamicVersionCode"
        versionCode = dynamicVersionCode
        versionName = dynamicVersionName

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        vectorDrawables {
            useSupportLibrary = true
        }

        val defaultPublicAppUrl = "https://nitronet.tronlovevip.workers.dev"
        val rawApiBaseUrl = (project.findProperty("NITRO_API_BASE_URL") as? String)
            ?.trim()
            ?.takeIf { it.isNotEmpty() && !it.contains(".run.app", ignoreCase = true) }
            ?: System.getenv("NITRO_API_BASE_URL")?.trim()
                ?.takeIf { it.isNotEmpty() && !it.contains(".run.app", ignoreCase = true) }
            ?: defaultPublicAppUrl
        val rawPublicAppUrl = (project.findProperty("NITRO_PUBLIC_APP_URL") as? String)
            ?.trim()
            ?.takeIf { it.isNotEmpty() && !it.contains(".run.app", ignoreCase = true) }
            ?: System.getenv("VITE_PUBLIC_APP_URL")?.trim()
                ?.takeIf { it.isNotEmpty() && !it.contains(".run.app", ignoreCase = true) }
            ?: System.getenv("NITRO_PUBLIC_APP_URL")?.trim()
                ?.takeIf { it.isNotEmpty() && !it.contains(".run.app", ignoreCase = true) }
            ?: rawApiBaseUrl
        buildConfigField("String", "NITRO_API_BASE_URL", "\"$rawApiBaseUrl\"")
        buildConfigField("String", "NITRO_PUBLIC_APP_URL", "\"$rawPublicAppUrl\"")
    }

    signingConfigs {
        val ciKeystorePath = System.getenv("ANDROID_KEYSTORE_PATH")?.trim()?.takeIf { it.isNotEmpty() }
        val ciKeystoreFile = ciKeystorePath?.let { file(it) }?.takeIf { it.exists() }
        val bundledB64File = file("nitro-debug-signing.b64.txt")
        val resolvedKeystoreFile: File? = when {
            ciKeystoreFile != null -> ciKeystoreFile
            bundledB64File.exists() -> {
                val outFile = File(
                    System.getProperty("java.io.tmpdir"),
                    "nitro-hotspot-debug-signing.keystore"
                )
                val decodedBytes = Base64.getMimeDecoder()
                    .decode(bundledB64File.readText().trim())
                if (!outFile.exists() || !outFile.readBytes().contentEquals(decodedBytes)) {
                    outFile.writeBytes(decodedBytes)
                }
                outFile
            }
            else -> null
        }
        create("nitroStable") {
            if (resolvedKeystoreFile != null) {
                storeFile = resolvedKeystoreFile
                if (ciKeystoreFile != null) {
                    storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD") ?: "android"
                    keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: "androiddebugkey"
                    keyPassword = System.getenv("ANDROID_KEY_PASSWORD") ?: storePassword
                } else {
                    storeType = "PKCS12"
                    storePassword = "android"
                    keyAlias = "androiddebugkey"
                    keyPassword = "android"
                }
            }
            enableV1Signing = true
            enableV2Signing = true
        }
    }

    buildTypes {
        val stableSigning = signingConfigs.findByName("nitroStable")
            ?.takeIf { it.storeFile?.exists() == true }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            if (stableSigning != null) {
                signingConfig = stableSigning
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isMinifyEnabled = false
            if (stableSigning != null) {
                signingConfig = stableSigning
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
        resources {
            excludes += "/META-INF/{AL2.0,LGPL2.1}"
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.activity.compose)

    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.animation)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    implementation(libs.androidx.navigation.compose)

    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.auth.ktx)
    implementation(libs.firebase.firestore.ktx)
    implementation(libs.firebase.storage.ktx)
    implementation(libs.firebase.messaging.ktx)

    implementation(libs.androidx.room.runtime)
    implementation(libs.androidx.room.ktx)
    ksp(libs.androidx.room.compiler)

    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.kotlinx.coroutines.play.services)
    implementation(libs.okhttp)

    implementation(libs.androidx.camera.core)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)
    implementation(libs.guava)
    implementation(libs.mlkit.barcode.scanning)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services.auth)
    implementation(libs.googleid)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.org.json)

    debugImplementation(libs.androidx.compose.ui.tooling)
    debugImplementation(libs.androidx.compose.ui.test.manifest)
}
