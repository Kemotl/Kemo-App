package app.kemo.mesh

import android.app.Activity
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential

class GoogleResult(val idToken: String, val email: String, val name: String)

/**
 * Optional "Sign in with Google". It only fills in your name/username and, if the server has
 * GOOGLE_CLIENT_ID set, lets you take your username back after reinstalling the app.
 * Needs Google Play services on the phone. Hidden when Config.GOOGLE_WEB_CLIENT_ID is empty.
 */
object GoogleAuth {
    val enabled: Boolean
        get() = Config.GOOGLE_WEB_CLIENT_ID.isNotBlank()

    suspend fun signIn(activity: Activity): GoogleResult? {
        if (!enabled) return null
        val option = GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(Config.GOOGLE_WEB_CLIENT_ID)
            .build()
        val request = GetCredentialRequest.Builder()
            .addCredentialOption(option)
            .build()
        val result = CredentialManager.create(activity).getCredential(activity, request)
        val cred = result.credential
        if (cred is CustomCredential && cred.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL) {
            val g = GoogleIdTokenCredential.createFrom(cred.data)
            return GoogleResult(g.idToken, g.id, g.displayName ?: "")
        }
        return null
    }
}
