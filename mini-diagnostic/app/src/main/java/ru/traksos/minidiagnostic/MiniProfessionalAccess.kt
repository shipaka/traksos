package ru.traksos.minidiagnostic

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

internal enum class MiniProfessionalAccess {
    CHECKING,
    ALLOWED_OWNER,
    DENIED_SIGNED_OUT,
    DENIED_EXPIRED,
    DENIED_TIER_UNCONFIRMED,
}

// A history subscription is deliberately not a professional entitlement.
// Until the server returns a signed/verified tier, only the device-bound owner
// grant can unlock material compiled into the private pilot APK.
internal fun miniProfessionalAccess(
    founderGateEnabled: Boolean,
    founderActive: Boolean,
    linked: Boolean,
    expiresAt: Long,
    now: Long,
): MiniProfessionalAccess = when {
    founderGateEnabled && founderActive -> MiniProfessionalAccess.ALLOWED_OWNER
    !linked -> MiniProfessionalAccess.DENIED_SIGNED_OUT
    expiresAt <= now -> MiniProfessionalAccess.DENIED_EXPIRED
    else -> MiniProfessionalAccess.DENIED_TIER_UNCONFIRMED
}

@Composable
internal fun rememberMiniProfessionalAccess(): MiniProfessionalAccess {
    val context = LocalContext.current
    var generation by remember { mutableIntStateOf(0) }
    val prefs = remember(context) {
        context.getSharedPreferences("mini_private_history_v1", Context.MODE_PRIVATE)
    }
    DisposableEffect(prefs) {
        val listener = SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
            if (key == null || key == "key" || key == "account" || key == "expiry") generation++
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    return produceState(MiniProfessionalAccess.CHECKING, context, generation) {
        val founderEnabled = MiniFounderGrant.enabled()
        val founderActive = founderEnabled && withContext(Dispatchers.IO) {
            MiniFounderGrant.active(context)
        }
        while (isActive) {
            val linked = MiniPrivateHistory.linked(context)
            val expiry = MiniPrivateHistory.expiry(context)
            val now = System.currentTimeMillis()
            value = miniProfessionalAccess(founderEnabled, founderActive, linked, expiry, now)
            if (!linked || expiry <= now || value.allowed()) break
            delay(minOf(expiry - now + 1L, 60_000L))
        }
    }.value
}

internal fun MiniProfessionalAccess.allowed(): Boolean = this == MiniProfessionalAccess.ALLOWED_OWNER
