package ru.traksos.minidiagnostic

// Retry a transport discovery failure at most once, before any proof exchange.
// No automatic retry of authentication failures, and no legacy fallback.
internal class MiniAuthRetryPolicy {
    private var permitted=true
    private var started=false
    fun allowRetry():Boolean {
        if(!permitted||started)return false
        permitted=false
        return true
    }
    fun authStarted(){started=true;permitted=false}
    fun cancel(){permitted=false}
}
