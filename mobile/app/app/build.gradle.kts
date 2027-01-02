import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val repo: File = rootDir.resolve("../..")

/** The interface of the desktop app, with the phone's own files laid over it. One source, nothing copied by hand. */
val phoneWeb by tasks.registering(Sync::class) {
    into(layout.buildDirectory.dir("phoneWeb"))
    duplicatesStrategy = DuplicatesStrategy.EXCLUDE // the first one wins
    from(repo.resolve("mobile/web")) { into("www") }
    from(repo.resolve("skynet_core/accounts/home.json")) { into("www/phone") } // where accounts live: the address and the public settings of our Firebase
    from(repo.resolve("desktop/ui/ring.js")) { into("www") } // the settings share it with the quick menu window
    from(repo.resolve("desktop/ui")) { into("www"); include("skynet-snow.js", "skynet-snow-draw.js", "skynet-ornaments.js") } // winter, the same as on the computer
    from(repo.resolve("desktop/ui/v2")) { into("www"); exclude("solo/**", "README.md") }
}

/** The alarm and the notification sound the same as on the computer. Android plays a notification only from the resources. */
val phoneSounds by tasks.registering(Sync::class) {
    into(layout.buildDirectory.dir("phoneRes"))
    from(repo.resolve("desktop/ui/v2/sounds")) { into("raw"); include("alarm.wav", "notify.wav") }
}

/** The key lies outside git. Without it the build is signed with this computer's debug key. */
val signing = Properties().apply { rootDir.resolve("signing.properties").takeIf { it.exists() }?.inputStream()?.use(::load) }

android {
    namespace = "app.skynet.phone"
    compileSdk = 36
    defaultConfig {
        applicationId = "app.skynet.phone"
        minSdk = 29
        targetSdk = 36
        versionCode = 31
        versionName = "1.0.11"
        ndk { abiFilters += listOf(findProperty("abi") as String? ?: "arm64-v8a", "armeabi-v7a") } // -Pabi=x86_64 for a virtual phone
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }
    signingConfigs {
        if (signing.containsKey("file")) create("skynet") {
            storeFile = rootDir.resolve(signing.getProperty("file"))
            storePassword = signing.getProperty("password")
            keyAlias = signing.getProperty("alias")
            keyPassword = signing.getProperty("password")
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs.findByName("skynet") ?: signingConfigs.getByName("debug") }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    sourceSets["main"].res.srcDir(layout.buildDirectory.dir("phoneRes"))
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("phoneWeb"))
    packaging { jniLibs { useLegacyPackaging = true; excludes += setOf("**/libsherpa-onnx-c-api.so", "**/libsherpa-onnx-cxx-api.so",
        // 32-bit phones do not listen for the phrase; the empty src/main/jniLibs/armeabi-v7a/libplain.so only lets the app install there
        "lib/armeabi-v7a/libsherpa-onnx-jni.so", "lib/armeabi-v7a/libonnxruntime.so") } } // packed: 9 MB in the file instead of 25
    lint { warningsAsErrors = false; disable += setOf("GradleDependency", "AndroidGradlePluginVersion", "NewerVersionAvailable") }
}

tasks.named("preBuild") { dependsOn(phoneWeb, phoneSounds) }

kotlin { compilerOptions { jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17 } }

dependencies {
    implementation("androidx.activity:activity-ktx:1.11.0")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.fragment:fragment-ktx:1.8.9")
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("k2fsa:sherpa-onnx:1.12.34@aar") // Apache-2.0
    implementation("org.itadaki:bzip2:0.9.1") // MIT
    implementation("com.journeyapps:zxing-android-embedded:4.3.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303") // the real one: in unit tests Android gives only empty stubs
    androidTestImplementation("androidx.test:runner:1.7.0")
    androidTestImplementation("androidx.test.ext:junit:1.3.0")
}
