import java.util.Properties

plugins {
    id("com.android.application")
}

val keystoreProps =
    Properties().apply {
        val file = rootProject.file("keystore.properties")
        if (file.exists()) file.inputStream().use { load(it) }
    }

android {
    namespace = "com.elecmonkey.koiro"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.elecmonkey.koiro"
        minSdk = 34
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }

    signingConfigs {
        if (keystoreProps.isNotEmpty()) {
            create("release") {
                storeFile = rootProject.file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfigs.findByName("release")?.let { signingConfig = it }
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

/** Puts the built web app into the APK under `assets/dist`, excluding desktop CLI installer bundles. */
abstract class PackWebDist : DefaultTask() {
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val dist: DirectoryProperty

    @get:OutputDirectory
    abstract val output: DirectoryProperty

    @get:Inject
    abstract val files: FileSystemOperations

    @TaskAction
    fun pack() {
        check(dist.file("index.html").get().asFile.exists()) {
            "apps/web/dist is missing. Run `pnpm --filter @koiro/web build` in the repository root first."
        }
        files.sync {
            from(dist) {
                exclude("downloads/**")
            }
            into(output.dir("dist"))
        }
    }
}

val packWebDist =
    tasks.register<PackWebDist>("packWebDist") {
        dist = rootProject.layout.projectDirectory.dir("../web/dist")
    }

androidComponents.onVariants { variant ->
    variant.sources.assets?.addGeneratedSourceDirectory(packWebDist, PackWebDist::output)
}
