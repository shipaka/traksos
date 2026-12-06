package ru.traksos.minidiagnostic

// Protocol observations from panzut/psa-diagnostika, Vci.cs and Discovery.cs.
// Independent implementation. USB passenger-car profile only; no TX or live authorization.
internal enum class CdpPsaAckKind(val label:String){
    PIN_STAGE("Ответ этапа подготовки контактов"),
    RELAY_STAGE("Ответ этапа подготовки коммутации"),
    CAN_STAGE("Ответ этапа настройки CAN"),
    TIMING_STAGE("Ответ этапа настройки времени"),
    RECEIVE_STAGE("Ответ этапа настройки приёма"),
    ECU_START("Наблюдаемый ответ начала сеанса PSA ABS"),
    CLOSE_STAGE("Ответ завершения сеанса; требуется проверка состояния"),
    IDLE_STATUS("Кандидат состояния покоя VCI"),
    ACTIVE_STATUS("Кандидат активного состояния VCI"),
    DIFFERENT_REPLY("Ответ отличается от наблюдаемого профиля"),
    NOT_PROFILE("Пара не относится к известному профилю")
}
internal object CdpPsaAcknowledgementEvidence {
    // Match only the exact published ABS setup, not every command beginning 66A.
    private const val absSetup="*66A_0_500_6AD_68D_000_6AD_01_3E_00_00_00_00_00d02_200#"
    private val status=Regex("\\*([01]) ([0-9]{1,5})")
    fun classify(request:String,reply:String):CdpPsaAckKind{
        if(request.length !in 2..1024 || reply.length !in 2..1024 ||
            (request+reply).any{it.code !in 32..126})return CdpPsaAckKind.NOT_PROFILE
        if(request=="*203"){
            val m=status.matchEntire(reply)?:return CdpPsaAckKind.DIFFERENT_REPLY
            if(m.groupValues[2].toInt()>65535)return CdpPsaAckKind.DIFFERENT_REPLY
            return if(m.groupValues[1]=="0")CdpPsaAckKind.IDLE_STATUS else CdpPsaAckKind.ACTIVE_STATUS
        }
        val expected=when(request){
            "*60b" -> "*114" to CdpPsaAckKind.PIN_STAGE
            "*60bc" -> "*106" to CdpPsaAckKind.RELAY_STAGE
            absSetup -> "*256" to CdpPsaAckKind.CAN_STAGE
            "*608f00_0A" -> "*0 10" to CdpPsaAckKind.TIMING_STAGE
            "*608pN" -> "*256" to CdpPsaAckKind.RECEIVE_STAGE
            "*608_81" -> "*193 208 143" to CdpPsaAckKind.ECU_START
            "*607" -> "*1" to CdpPsaAckKind.CLOSE_STAGE
            else -> return CdpPsaAckKind.NOT_PROFILE
        }
        return if(reply==expected.first)expected.second else CdpPsaAckKind.DIFFERENT_REPLY
    }
    fun review(transcript:String):Map<CdpPsaAckKind,Int>{
        if(transcript.length !in 1..8192)return emptyMap()
        val rows=transcript.lineSequence().filter{it.isNotBlank()}.toList()
        if(rows.size>128)return emptyMap()
        val line=Regex("^(TX|RX) (\\*[ -~]{1,1023})$")
        val counts=mutableMapOf<CdpPsaAckKind,Int>()
        var pending:String?=null
        var overlap=false
        for(row in rows){
            val m=line.matchEntire(row)?:return emptyMap()
            val frame=m.groupValues[2]
            if(m.groupValues[1]=="TX"){
                if(pending!=null)overlap=true
                pending=frame
            }else{
                if(!overlap)pending?.let{
                    val kind=classify(it,frame)
                    if(kind!=CdpPsaAckKind.NOT_PROFILE)counts[kind]=(counts[kind]?:0)+1
                }
                pending=null;overlap=false
            }
        }
        return counts.toMap()
    }
}
