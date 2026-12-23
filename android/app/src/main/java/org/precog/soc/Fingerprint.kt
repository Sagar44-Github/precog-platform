package org.precog.soc

import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity

/** Asks for the fingerprint, the face or the screen lock. The answer is "confirmed", "refused" or "not_set_up". */
object Fingerprint {
    private const val EITHER = BIOMETRIC_WEAK or DEVICE_CREDENTIAL

    fun ask(activity: FragmentActivity, title: String, text: String, answer: (String) -> Unit) {
        if (BiometricManager.from(activity).canAuthenticate(EITHER) != BiometricManager.BIOMETRIC_SUCCESS) {
            answer("not_set_up")
            return
        }
        val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = answer("confirmed")

            // Also when the person cancels. A finger that does not match is not the end: Android asks again by itself.
            override fun onAuthenticationError(code: Int, reason: CharSequence) = answer("refused")
        })
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle(title.ifEmpty { "Confirm the response" })
                .setSubtitle(text)
                .setAllowedAuthenticators(EITHER)
                .build(),
        )
    }
}
