package ru.traksos.minidiagnostic

// Independent command vocabulary from the published CDP+ experiments.
// The commands with bus side effects are reference-only. The only live
// encoder is the existing metadata driver. No inferred truck route or replay.
internal enum class CdpCommandRole { METADATA, INITIALIZATION, CAN_CONFIGURATION, TIMING, RECEIVE_MODE, SESSION, DTC_READ, OTHER_ECU, PERIODIC, UNKNOWN }
internal object CdpCommandVocabulary {
    fun role(frame:String):CdpCommandRole {
        if(frame.length !in 2..1024 || frame.any{it.code !in 32..126})return CdpCommandRole.UNKNOWN
        return when {
            BenchMetaKey.entries.any{it.command==frame}->CdpCommandRole.METADATA
            frame=="*60b"||frame=="*60bc"->CdpCommandRole.INITIALIZATION
            frame=="*607"||frame=="*608_81"->CdpCommandRole.SESSION
            frame.startsWith("*668_")||frame.startsWith("*66A_")->CdpCommandRole.CAN_CONFIGURATION
            frame=="*608f00_0A"->CdpCommandRole.TIMING
            frame=="*608pN"->CdpCommandRole.RECEIVE_MODE
            frame=="*608_17_FF_00"||frame=="*608_18_00_FF_00"||frame=="*608_19_02_FF"->CdpCommandRole.DTC_READ
            frame.startsWith("*608_")||frame.startsWith("*609_")->CdpCommandRole.OTHER_ECU
            frame.startsWith("*606")->CdpCommandRole.PERIODIC
            else->CdpCommandRole.UNKNOWN
        }
    }

    // Decimal ECU response documented for the specific PSA KWP ABS profile.
    // Requires an explicit known request association; *87 alone is not a DTC result.
    sealed interface KwpReadResult {
        data class Records(val codes:List<Pair<Int,Int>>):KwpReadResult
        data class Negative(val reason:Int):KwpReadResult
        object Invalid:KwpReadResult
    }
    fun decodePsaKwpDtc(request:String,reply:String):KwpReadResult {
        if(request!="*608_17_FF_00"||reply.length !in 3..4097||!reply.endsWith("\r"))return KwpReadResult.Invalid
        val body=reply.dropLast(1)
        if(!body.startsWith("*")||body.any{it.code !in 32..126})return KwpReadResult.Invalid
        val values=body.drop(1).trimEnd(' ').split(' ').filter{it.isNotEmpty()}
        if(values.size !in 2..767)return KwpReadResult.Invalid
        val b=values.map{v->
            if(!v.matches(Regex("[0-9]{1,3}")))return KwpReadResult.Invalid
            v.toInt().takeIf{it in 0..255}?:return KwpReadResult.Invalid
        }
        if(b.size==3&&b[0]==127&&b[1]==23)return KwpReadResult.Negative(b[2])
        if(b[0]!=87||b.size!=2+b[1]*3)return KwpReadResult.Invalid
        return KwpReadResult.Records(b.drop(2).chunked(3).map{((it[0] shl 8) or it[1]) to it[2]})
    }
}
