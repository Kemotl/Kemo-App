package app.kemo.mesh

object Config {
    /**
     * Default relay server, for example "wss://kemo-mesh.onrender.com".
     * You can leave it empty and type the address inside the app instead (tab "أنا").
     */
    const val DEFAULT_SERVER_URL = ""

    /**
     * Google "Web application" OAuth client ID (ends with .apps.googleusercontent.com).
     * Leave empty to hide the Google sign-in button. See SETUP.md, part 3.
     */
    const val GOOGLE_WEB_CLIENT_ID = ""
}
