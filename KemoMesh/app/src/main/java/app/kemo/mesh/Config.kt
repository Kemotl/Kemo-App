package app.kemo.mesh

object Config {
    const val SERVER = BuildConfig.SERVER
    val WEB = SERVER.replaceFirst("ws", "http").removeSuffix("/ws")
    const val RELEASES = "https://api.github.com/repos/Kemotl/Kemo-App/releases/latest"
}
