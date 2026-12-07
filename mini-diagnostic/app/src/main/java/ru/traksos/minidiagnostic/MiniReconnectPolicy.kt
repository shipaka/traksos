package ru.traksos.minidiagnostic

// Bounded retries for the no-command SPP probe only. No ECU session or
// metadata, clearing, calibration or actuator command is replayed.
internal data class MiniReconnectPolicy(val attempt:Int=0,val dueMs:Long?=null) {
    fun afterFailure(nowMs:Long):MiniReconnectPolicy =
        if(attempt>=DELAYS.size)copy(dueMs=null)
        else copy(dueMs=nowMs+DELAYS[attempt])
    fun ready(nowMs:Long,health:MiniBluetoothHealth,foreground:Boolean,busy:Boolean,selected:Boolean):Boolean =
        dueMs?.let{nowMs>=it}==true && health==MiniBluetoothHealth.READY && foreground && !busy && selected
    fun begin():MiniReconnectPolicy {
        check(dueMs!=null && attempt<DELAYS.size)
        return copy(attempt=attempt+1,dueMs=null)
    }
    companion object {
        val DELAYS=listOf(2000L,4000L,8000L)
        // A brief transport open must not renew an exhausted retry budget.
        const val STABLE_LINK_MS=60_000L
        fun attemptAfterLinkLoss(attempt:Int,openedAtMs:Long?,nowMs:Long):Int {
            val bounded=attempt.coerceIn(0,DELAYS.size)
            return if(openedAtMs!=null && openedAtMs>=0 && nowMs>=openedAtMs &&
                nowMs-openedAtMs>=STABLE_LINK_MS) 0 else bounded
        }
    }
}

internal enum class MiniSampleQuality { AVAILABLE, LINK_LOST, RECONNECTING, DATA_STALE }
internal object MiniParameterContinuity {
    // A disconnected zero is a visual sentinel only, not a sensor value.
    fun plotValue(sample:MiniParameterSample,channel:String):Double? =
        if(sample.quality!=MiniSampleQuality.AVAILABLE)0.0 else sample.values[channel]?.takeIf{it.isFinite()}
    fun storedValue(quality:MiniSampleQuality,value:Double?):Double? =
        if(quality==MiniSampleQuality.AVAILABLE)value?.takeIf{it.isFinite()} else null
    fun demoQuality(now:Long,lostAt:Long?):MiniSampleQuality=when{
        lostAt==null -> MiniSampleQuality.AVAILABLE
        now-lostAt<2000 -> MiniSampleQuality.LINK_LOST
        now-lostAt<5000 -> MiniSampleQuality.RECONNECTING
        else -> MiniSampleQuality.AVAILABLE
    }
}
