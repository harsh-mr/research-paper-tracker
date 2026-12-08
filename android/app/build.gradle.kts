plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.quantafeed.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.quantafeed.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 3
        versionName = "1.0.2"

        buildConfigField("String", "APP_URL", "\"https://papers.quantafeed.com/\"")
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        getByName("debug") {
            enableV1Signing = true
            enableV2Signing = true
            enableV3Signing = true
        }
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
            isMinifyEnabled = false
        }
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            // Sign release with debug keystore by default when no release keystore is configured,
            // or supply QUANTA_STORE_FILE / QUANTA_KEY_ALIAS env vars for Play Store builds.
            val storeFilePath = System.getenv("QUANTA_STORE_FILE")
            signingConfig = if (!storeFilePath.isNullOrBlank()) {
                signingConfigs.create("release") {
                    storeFile = file(storeFilePath)
                    storePassword = System.getenv("QUANTA_STORE_PASSWORD") ?: ""
                    keyAlias = System.getenv("QUANTA_KEY_ALIAS") ?: ""
                    keyPassword = System.getenv("QUANTA_KEY_PASSWORD") ?: ""
                    enableV1Signing = true
                    enableV2Signing = true
                    enableV3Signing = true
                }
            } else {
                signingConfigs.getByName("debug")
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

    packaging {
        resources {
            excludes += setOf(
                "META-INF/*.kotlin_module",
                "META-INF/AL2.0",
                "META-INF/LGPL2.1",
                "kotlin/**",
                "DebugProbesKt.bin",
            )
        }
    }
}

dependencies {
    // Zero third-party UI/framework dependencies — pure Android SDK + Kotlin stdlib
    // keeps the release APK under ~200 KB and cold startup near-instant.
}
