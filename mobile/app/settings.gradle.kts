pluginManagement { repositories { google(); mavenCentral(); gradlePluginPortal() } }
dependencyResolutionManagement {
    repositoriesMode = RepositoriesMode.FAIL_ON_PROJECT_REPOS
    repositories {
        google(); mavenCentral()
        exclusiveContent { // the recognizer of the wake phrase is published only there
            forRepository { ivy("https://github.com/k2-fsa/sherpa-onnx/releases/download") { patternLayout { artifact("v[revision]/[module]-[revision].[ext]") }; metadataSources { artifact() } } }
            filter { includeModule("k2fsa", "sherpa-onnx") }
        }
    }
}
rootProject.name = "Skynet"
include(":app")
