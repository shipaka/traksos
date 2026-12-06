package ru.traksos.minidiagnostic

internal enum class MiniSppServiceAction { START, IGNORE, STOP_IDLE, STOP_CURRENT }

// Generation-aware lifecycle decisions. Does not access Bluetooth or send ECU data.
internal object MiniSppServiceGate {
    fun decide(request:Long, service:Long, owner:Long, phase:MiniSppPhase,
        stopRequest:Boolean):MiniSppServiceAction {
        val active=phase==MiniSppPhase.CONNECTING || phase==MiniSppPhase.CONNECTED
        if(!active)return MiniSppServiceAction.STOP_IDLE
        if(request!=owner)return MiniSppServiceAction.IGNORE
        if(stopRequest)return if(service==owner)MiniSppServiceAction.STOP_CURRENT
            else MiniSppServiceAction.IGNORE
        if(service==owner)return MiniSppServiceAction.IGNORE
        return if(phase==MiniSppPhase.CONNECTING)MiniSppServiceAction.START
            else MiniSppServiceAction.IGNORE
    }
}
