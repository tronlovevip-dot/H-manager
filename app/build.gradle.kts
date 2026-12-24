import java.io.File
import java.util.Base64
import org.gradle.api.GradleException

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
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
        resourceConfigurations += listOf("ar", "en")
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
        val rawGithubRepo = (project.findProperty("NITRO_GITHUB_REPO") as? String)
            ?.trim()
            ?.takeIf { it.isNotEmpty() && it.contains("/") }
            ?: System.getenv("NITRO_GITHUB_REPO")?.trim()?.takeIf { it.isNotEmpty() && it.contains("/") }
            ?: System.getenv("GITHUB_REPOSITORY")?.trim()?.takeIf { it.isNotEmpty() && it.contains("/") }
            ?: "H-manager/H-manager"
        val bundledWebEpochSec = (project.findProperty("NITRO_BUNDLED_WEB_EPOCH_SEC") as? String)
            ?.trim()
            ?.toLongOrNull()
            ?: System.getenv("NITRO_BUNDLED_WEB_EPOCH_SEC")?.trim()?.toLongOrNull()
            ?: (System.currentTimeMillis() / 1000L)
        buildConfigField("String", "NITRO_API_BASE_URL", "\"$rawApiBaseUrl\"")
        buildConfigField("String", "NITRO_PUBLIC_APP_URL", "\"$rawPublicAppUrl\"")
        buildConfigField("String", "NITRO_GITHUB_REPO", "\"$rawGithubRepo\"")
        buildConfigField("long", "NITRO_BUNDLED_WEB_EPOCH_SEC", "${bundledWebEpochSec}L")
    }

    val ciKeystorePath = System.getenv("ANDROID_KEYSTORE_PATH")?.trim()?.takeIf { it.isNotEmpty() }
    val ciKeystoreFile = ciKeystorePath?.let { file(it) }?.takeIf { it.exists() }
    val releaseStorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")?.trim()?.takeIf { it.isNotEmpty() }
    val releaseKeyAlias = System.getenv("ANDROID_KEY_ALIAS")?.trim()?.takeIf { it.isNotEmpty() }
    val releaseKeyPassword = System.getenv("ANDROID_KEY_PASSWORD")?.trim()?.takeIf { it.isNotEmpty() }
    val hasExplicitReleaseSigning =
        ciKeystoreFile != null &&
            releaseStorePassword != null &&
            releaseKeyAlias != null &&
            releaseKeyPassword != null

    signingConfigs {
        val bundledDebugB64File = file("nitro-debug-signing.b64.txt")
        val resolvedDebugKeystoreFile: File? = when {
            ciKeystoreFile != null -> ciKeystoreFile
            bundledDebugB64File.exists() -> {
                val outFile = File(
                    System.getProperty("java.io.tmpdir"),
                    "nitro-hotspot-debug-signing.keystore"
                )
                val decodedBytes = Base64.getMimeDecoder()
                    .decode(bundledDebugB64File.readText().trim())
                if (!outFile.exists() || !outFile.readBytes().contentEquals(decodedBytes)) {
                    outFile.writeBytes(decodedBytes)
                }
                outFile
            }
            else -> null
        }

        create("nitroDebug") {
            if (resolvedDebugKeystoreFile != null) {
                storeFile = resolvedDebugKeystoreFile
                if (ciKeystoreFile != null) {
                    storePassword = releaseStorePassword ?: "android"
                    keyAlias = releaseKeyAlias ?: "androiddebugkey"
                    keyPassword = releaseKeyPassword ?: storePassword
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

        if (hasExplicitReleaseSigning) {
            create("nitroRelease") {
                storeFile = ciKeystoreFile
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
                enableV1Signing = true
                enableV2Signing = true
            }
        }
    }

    buildTypes {
        val debugSigning = signingConfigs.findByName("nitroDebug")
            ?.takeIf { it.storeFile?.exists() == true }
        val releaseSigning = signingConfigs.findByName("nitroRelease")
            ?.takeIf { it.storeFile?.exists() == true }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            if (releaseSigning != null) {
                signingConfig = releaseSigning
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isMinifyEnabled = false
            if (debugSigning != null) {
                signingConfig = debugSigning
            }
        }
    }

    gradle.taskGraph.whenReady {
        val isReleasePackagingRequested = allTasks.any { task ->
            val lower = task.name.lowercase()
            lower.contains("release") && (
                lower.startsWith("assemble") ||
                    lower.startsWith("bundle") ||
                    lower.startsWith("package") ||
                    lower.startsWith("sign")
                )
        }
        if (isReleasePackagingRequested && !hasExplicitReleaseSigning) {
            throw GradleException(
                "NITRO Release signing is not configured. Refusing to fall back to the debug keystore. " +
                    "Set ANDROID_KEYSTORE_PATH, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, and ANDROID_KEY_PASSWORD."
            )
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
    implementation(libs.androidx.activity.ktx)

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

    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.webkit)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.credentials)
    implementation(libs.androidx.credentials.play.services.auth)
    implementation(libs.googleid)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
    testImplementation(libs.org.json)
}
