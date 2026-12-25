package ru.traksos.minidiagnostic

// Independent parser for observed ASCII replies from the published DS150E
// Bluetooth passenger-car experiment. No ECU semantics or live TX capability.
// In particular an adapter ACK is not evidence that the ECU has zero DTCs.
internal sealed interface CdpReply {
    data class Parameter(val index:Int,val bytes:List<Int>):CdpReply
    data class AdapterStatus(val kind:String,val value:Int?):CdpReply
    data class AdapterError(val reason:String):CdpReply
    object Unknown:CdpReply
}
internal object CdpReplyParser {
    fun parse(frame:String):CdpReply {
        if(frame.length !in 3..1025 || !frame.endsWith("\r")) return CdpReply.Unknown
        val s=frame.dropLast(1)
        if(s.any { it.code !in 32..126 }) return CdpReply.Unknown
        val tokens=s.split(' ')
        if(tokens.firstOrNull()=="*97") {
            if(tokens.size !in 3..258 || !tokens[1].matches(Regex("[0-9A-Fa-f]{2}")))
                return CdpReply.Unknown
            val bytes=tokens.drop(2).map {
                if(!it.matches(Regex("[0-9]{1,3}"))) return CdpReply.Unknown
                it.toInt().takeIf { n -> n in 0..255 } ?: return CdpReply.Unknown
            }
            return CdpReply.Parameter(tokens[1].toInt(16),bytes)
        }
        if(s in setOf("*121","*255","*256")) return CdpReply.AdapterStatus(s.drop(1),null)
        if(tokens.size==2 && tokens[0] in listOf("*80","*88") &&
            tokens[1].matches(Regex("[0-9]{1,5}")))
            return CdpReply.AdapterStatus(tokens[0].drop(1),tokens[1].toInt())
        val reason=when(s) {
            "*Wrong cable!" -> "WRONG_CABLE"
            "*Unsupported voltage" -> "UNSUPPORTED_VOLTAGE"
            "*No answer to init!", "*No response to ECU init" -> "INIT_NO_RESPONSE"
            "*No respons" -> "ECU_NO_RESPONSE"
            "*No respons to 5baud!", "*No answer to 5baud init!" -> "KLINE_NO_RESPONSE"
            "*KW1 & KW2 error", "*Timeout waiting for KW1&KW2" -> "KWP_INIT_ERROR"
            "*Keep alive message error" -> "KEEPALIVE_ERROR"
            "*ArbId error" -> "ARBITRATION_ID_ERROR"
            else -> null
        }
        return reason?.let { CdpReply.AdapterError(it) } ?: CdpReply.Unknown
    }
}
