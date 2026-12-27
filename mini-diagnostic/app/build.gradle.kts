import java.net.URI
import java.security.MessageDigest
import groovy.json.JsonOutput

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}
// Release signing material is provided only by a trusted local release environment.
val signingNames = listOf("TRAKSOS_MINI_KEYSTORE", "TRAKSOS_MINI_STORE_PASSWORD",
    "TRAKSOS_MINI_KEY_ALIAS", "TRAKSOS_MINI_KEY_PASSWORD")
val signingValues = signingNames.map { providers.environmentVariable(it).orNull?.takeIf(String::isNotBlank) }
val hasReleaseSigning = signingValues.all { it != null }
require(hasReleaseSigning || signingValues.all { it == null }) {
    "Incomplete Mini Diagnostic release signing environment"
}
val miniResearchBase = providers.environmentVariable("TRAKSOS_MINI_API_URL").orNull.orEmpty().trimEnd('/')
require(miniResearchBase.isEmpty() || (URI(miniResearchBase).let { it.scheme == "https" && it.host != null && it.userInfo == null && it.query == null && it.fragment == null && (it.path.isEmpty() || it.path == "/") })) { "Mini API must be an HTTPS origin" }
// Public verification key only. Private signing key stays outside the repo.
val repairPublicKey=providers.environmentVariable("TRAKSOS_MINI_REPAIR_PUBLIC_KEY").orNull.orEmpty()
require(repairPublicKey.isEmpty() || (repairPublicKey.length<=2048 && repairPublicKey.matches(Regex("[A-Za-z0-9+/=]+")))) { "Invalid repair public key encoding" }
val founderPublicKey=providers.environmentVariable("TRAKSOS_MINI_FOUNDER_PUBLIC_KEY").orNull.orEmpty()
val founderRequired=providers.environmentVariable("TRAKSOS_MINI_FOUNDER_REQUIRED").orNull=="true"
require(founderPublicKey.isEmpty() || (founderPublicKey.length<=2048 && founderPublicKey.matches(Regex("[A-Za-z0-9+/=]+")))) { "Invalid founder public key" }
val pilotBuild = providers.environmentVariable("TRAKSOS_MINI_PILOT_BUILD").orNull=="true"
// The emulator fixture is a separate APK. No property can substitute its
// launch code into the APKs installed on drivers' phones.
val miniUiFixture = providers.gradleProperty("miniUiFixture").orNull == "true"
if (miniUiFixture) {
    require(!pilotBuild && !hasReleaseSigning && miniResearchBase.isEmpty()) {
        "Offline UI fixtures cannot be built in a pilot, signed or connected environment"
    }
}
if(founderRequired){ require(pilotBuild && founderPublicKey.isNotBlank()) { "Founder gate requires pilot and public key" } }
if(pilotBuild){
    require(hasReleaseSigning) {"Pilot releases require the persistent private APK signing configuration"}
    require(miniResearchBase.isNotBlank()) {"Pilot release requires the HTTPS update origin"}
    require((providers.environmentVariable("TRAKSOS_MINI_VERSION_CODE").orNull?.toIntOrNull() ?: 0)>0) {"Pilot versionCode must be explicitly assigned"}
    require(!providers.environmentVariable("TRAKSOS_MINI_VERSION_NAME").orNull.isNullOrBlank()) {"Pilot versionName must be explicit"}
}
android {
    namespace = "ru.traksos.minidiagnostic"
    compileSdk = 35
    defaultConfig {
        applicationId = "ru.traksos.minidiagnostic"
        minSdk = 24
        targetSdk = 35
        versionCode = providers.environmentVariable("TRAKSOS_MINI_VERSION_CODE").orNull?.toInt() ?: 2
        versionName = providers.environmentVariable("TRAKSOS_MINI_VERSION_NAME").orNull ?: "0.2"
        buildConfigField("String", "MINI_API_URL", "\""+miniResearchBase+"\"")
        buildConfigField("boolean", "MINI_PILOT_BUILD", pilotBuild.toString())
        buildConfigField("boolean", "MINI_FOUNDER_REQUIRED", founderRequired.toString())
        buildConfigField("String", "MINI_FOUNDER_PUBLIC_KEY", "\""+founderPublicKey+"\"")
        buildConfigField("String", "MINI_REPAIR_PUBLIC_KEY", "\""+repairPublicKey+"\"")
    }
    signingConfigs {
        if (hasReleaseSigning) create("privateRelease") {
            storeFile = file(signingValues[0]!!)
            storePassword = signingValues[1]!!
            keyAlias = signingValues[2]!!
            keyPassword = signingValues[3]!!
        }
    }
    buildTypes {
        if (miniUiFixture) {
            val standardDebug = getByName("debug")
            create("uiFixture") {
                initWith(standardDebug)
                matchingFallbacks += listOf("debug")
                versionNameSuffix = "-ui-fixture"
            }
        }
        getByName("release") {
            isDebuggable = false
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (hasReleaseSigning) signingConfig = signingConfigs.getByName("privateRelease")
        }
    }
    buildFeatures { compose = true; buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}
// Share only the normal startup function. Keep distinct Android source roots
// and do not import unrelated release-only sources into the debug build.
val miniDebugEntryDir = layout.buildDirectory.dir("generated/miniDebugEntry")
val copyMiniDebugEntry = tasks.register<Sync>("copyMiniDebugEntry") {
    from(layout.projectDirectory.dir("src/release/java")) {
        include("ru/traksos/minidiagnostic/MiniScanPreview.kt")
    }
    into(miniDebugEntryDir)
}
android.sourceSets.getByName("debug").java.srcDir(miniDebugEntryDir)
tasks.named("preBuild").configure { dependsOn(copyMiniDebugEntry) }

dependencies {
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.work:work-runtime-ktx:2.9.1")
    implementation("androidx.compose.material3:material3:1.3.1")
    implementation("androidx.compose.foundation:foundation:1.7.5")
    testImplementation("junit:junit:4.13.2")
}

 // Fingerprint the complete handwritten Kotlin source bundle, including the
 // compiled-in diagnostic dictionaries and their lookup logic. Not a signature.
val miniSourceRoot = layout.projectDirectory.dir("src/main/java").asFile
val miniSourceFiles = fileTree(miniSourceRoot) { include("**/*.kt") }
val miniManifestDir = layout.buildDirectory.dir("generated/miniSourceManifest")
val generateMiniSourceManifest = tasks.register("generateMiniSourceManifest") {
    inputs.files(miniSourceFiles).withPathSensitivity(PathSensitivity.RELATIVE)
    outputs.dir(miniManifestDir)
    doLast {
        fun sha(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes)
            .joinToString("") { "%02x".format(it.toInt() and 255) }
        val rows = miniSourceFiles.files.map { source ->
            val relative = source.relativeTo(miniSourceRoot).invariantSeparatorsPath
            require(relative.matches(Regex("[A-Za-z0-9_./-]+"))) { "Unexpected Mini source path" }
            mapOf("path" to relative, "sha256" to sha(source.readBytes()))
        }.sortedBy { it.getValue("path") }
        require(rows.isNotEmpty())
        val canonical = rows.joinToString("") { it.getValue("path") + ":" + it.getValue("sha256") + "\n" }
        val manifest = linkedMapOf("schema" to 1, "scope" to "main-kotlin-sources",
            "algorithm" to "SHA-256", "bundleSha256" to sha(canonical.toByteArray(Charsets.UTF_8)), "files" to rows)
        val output = miniManifestDir.get().file("mini-source-manifest.json").asFile
        output.parentFile.mkdirs()
        output.writeText(JsonOutput.prettyPrint(JsonOutput.toJson(manifest)) + "\n", Charsets.UTF_8)
    }
}
android.sourceSets.getByName("main").assets.srcDir(miniManifestDir)
tasks.named("preBuild").configure { dependsOn(generateMiniSourceManifest) }

// Internal owner pilot only. Never package candidate data in a normal release.
if (pilotBuild && founderRequired) {
    val mazFounderAssetsDir = layout.buildDirectory.dir("generated/mazFounderAssets")
    val copyMazFounderAssets = tasks.register<Sync>("copyMazFounderAssets") {
        from(layout.projectDirectory.file("src/debug/assets/maz-candidate-lookup.tsv"))
        from(layout.projectDirectory.file("src/debug/assets/maz-repair-reference.tsv"))
        into(mazFounderAssetsDir)
    }
    android.sourceSets.getByName("release").assets.srcDir(mazFounderAssetsDir)
    tasks.named("preBuild").configure { dependsOn(copyMazFounderAssets) }
}


// Read the same research originals as TechBase staging, never a second editable dataset.
// The allowlist is intentionally narrow; a normal release receives none of these assets.
val pilotWorkshopResearchNames = listOf(
    "hino-n04ctf-electrical-r5-20261207.json",
    "isuzu-elf-electrical-r5-20261207.json",
    "isuzu-denso-2004-electrical-giga-manuals-r6-20261207.json",
    "shacman-electrical-r29-2026-12-07.json"
)
val pilotWorkshopResearchDir = layout.buildDirectory.dir("generated/pilotWorkshopResearch")
val copyPilotWorkshopResearch = tasks.register<Sync>("copyPilotWorkshopResearch") {
    val sourceDir = layout.projectDirectory.dir("../docs/research-data")
    from(sourceDir) { include(pilotWorkshopResearchNames) }
    into(pilotWorkshopResearchDir.map { it.dir("pilot-workshop") })
    doFirst {
        pilotWorkshopResearchNames.forEach { name ->
            require(sourceDir.file(name).asFile.isFile) { "Missing pilot workshop research: $name" }
        }
    }
}
android.sourceSets.getByName("debug").assets.srcDir(pilotWorkshopResearchDir)
if (pilotBuild && founderRequired) {
    android.sourceSets.getByName("release").assets.srcDir(pilotWorkshopResearchDir)
}
tasks.named("preBuild").configure { dependsOn(copyPilotWorkshopResearch) }

// Opt-in research snapshot export from the same Kotlin data used by the app.
// Run :app:testDebugUnitTest --tests '*TechBaseSnapshotJsonTest' -PminiReferenceExport=true
if (providers.gradleProperty("miniReferenceExport").orNull == "true") {
    val referenceOutput = layout.buildDirectory.file("exports/mini-reference-v1.json")
    tasks.withType<org.gradle.api.tasks.testing.Test>().configureEach {
        if (name == "testDebugUnitTest") {
            systemProperty("traksos.mini.snapshot.output", referenceOutput.get().asFile.absolutePath)
            testLogging {
                events("failed")
                exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
                showExceptions = true
                showCauses = true
                showStackTraces = true
            }
            outputs.file(referenceOutput)
            outputs.file(layout.buildDirectory.file("exports/mini-reference-v1.json.sha256"))
            outputs.file(layout.buildDirectory.file("exports/mini-reference-v2.json"))
            outputs.file(layout.buildDirectory.file("exports/mini-reference-v2.json.sha256"))
            outputs.upToDateWhen { false }
        }
    }
}
