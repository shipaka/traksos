package ru.traksos.minidiagnostic

import android.content.Intent
import androidx.compose.runtime.Composable

// Release (including the signed pilot) always follows the normal startup path.
@Composable
@Suppress("UNUSED_PARAMETER")
internal fun MiniScanPreview(intent: Intent?, content: @Composable () -> Unit) {
    content()
}

// No alternate inputs in the driver app, even with an explicit launch extra.
@Composable
internal fun MiniReviewMarker() = Unit
