// Run  node android/prepare.js  first. It puts the app itself in the assets, and its version in version.txt.
plugins {
    id("com.android.application")
}

val soffan = file("../version.txt").readText().trim()

android {
    namespace = "io.github.fqfkrazz.soffan"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.fqfkrazz.soffan"
        minSdk = 26
        targetSdk = 36 // from 37 the user has to allow ACCESS_LOCAL_NETWORK before a server at home can be reached
        versionName = soffan
        versionCode = soffan.split(".").fold(0) { all, part -> all * 1000 + part.toInt() }
    }
    dependenciesInfo { // a list that only Google can read
        includeInApk = false
        includeInBundle = false
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.media3:media3-exoplayer:1.11.2")
    implementation("androidx.media3:media3-exoplayer-hls:1.11.2")
}
