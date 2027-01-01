plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keyFile = System.getenv("BUZZ_KEY_FILE")

android {
    namespace = "app.kemo.mesh"
    compileSdk = 34

    defaultConfig {
        applicationId = "app.kemo.mesh"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("BUZZ_VERSION") ?: "100").toInt()
        versionName = "1.0.$versionCode"
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a", "x86_64") }
        buildConfigField("String", "SERVER", "\"${System.getenv("BUZZ_SERVER") ?: "wss://chat-cloud.kemootak999k.workers.dev/ws"}\"")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (keyFile != null) create("release") {
            storeFile = file(keyFile)
            storePassword = System.getenv("BUZZ_KEY_PASSWORD")
            keyAlias = "buzz"
            keyPassword = System.getenv("BUZZ_KEY_PASSWORD")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release") // without the key the APK stays unsigned and cannot be installed
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { buildConfig = true }
    packaging { resources { excludes += "/META-INF/{AL2.0,LGPL2.1}" } }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.crypto.tink:tink-android:1.13.0") // X25519 only; the rest is the standard Android crypto
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.journeyapps:zxing-android-embedded:4.3.0") // QR codes, works without Google services
    implementation("net.zetetic:sqlcipher-android:4.6.1@aar")
    implementation("androidx.sqlite:sqlite:2.4.0")
    implementation("com.google.ai.edge.litertlm:litertlm-android:0.19.1") // runs the AI model on the phone; older ones cannot open the Arabic model, newer ones need two more libraries

    androidTestImplementation("androidx.test:runner:1.6.2")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
}
