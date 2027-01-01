plugins {
  id("com.android.application")
  id("org.jetbrains.kotlin.android")
  id("com.margelo.nitroui")
}

// CI writes the Firebase config for published builds; without it, push stays off.
if (file("google-services.json").exists()) {
  apply(plugin = "com.google.gms.google-services")
}

android {
  namespace = "com.t3tools.nitrotrial"
  compileSdk = 36
  ndkVersion = "29.0.14206865"
  defaultConfig {
    applicationId = "com.t3tools.nitrotrial"
    minSdk = 26
    targetSdk = 36
    versionCode = providers.gradleProperty("nitroVersionCode").orNull?.toInt() ?: 1
    versionName = providers.gradleProperty("nitroVersionName").orNull ?: "1.0"
    // Fork: published builds update from this feed; without it, ForkUpdater stays off.
    resValue("string", "fork_update_feed_url", providers.gradleProperty("forkUpdateFeedUrl").orNull ?: "")
  }
  sourceSets["main"].jniLibs.srcDir("../../../mobile/modules/t3-terminal/android/src/main/jniLibs")
  // Fork: the TinyASR speech recognizer (T3Voice's TinyAsrNative.kt).
  sourceSets["main"].jniLibs.srcDir("../../../../native/tinyasr/jniLibs")
  signingConfigs {
    getByName("debug") {
      storeFile = file("debug.keystore")
      storePassword = "android"
      keyAlias = "androiddebugkey"
      keyPassword = "android"
    }
    // Published builds sign with the release key from CI; local builds keep the debug key.
    System.getenv("NITRO_ANDROID_KEYSTORE_PATH")?.let { path ->
      create("release") {
        storeFile = file(path)
        storePassword = System.getenv("NITRO_ANDROID_KEYSTORE_PASSWORD")
        keyAlias = System.getenv("NITRO_ANDROID_KEY_ALIAS")
        keyPassword = System.getenv("NITRO_ANDROID_KEY_PASSWORD")
      }
    }
  }
  buildTypes {
    getByName("debug") {
      signingConfig = signingConfigs.getByName("debug")
    }
    getByName("release") {
      signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
    }
  }
}

dependencies {
  val runtime = project(":runtime")
  implementation(runtime)
  // Fork: background updates (ForkUpdater.kt).
  implementation("androidx.work:work-runtime:2.10.5")
  testImplementation("junit:junit:4.13.2")
  testImplementation("org.json:json:20250517")
}
