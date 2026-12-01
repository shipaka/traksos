package ru.traksos.minidiagnostic

import java.util.Locale

// One manually normalized capture, complete UDS PDUs. A peer label is a declared
// response address, not authenticated ECU identity or a verified TX/RX mapping.
object MiniIdentityTrace {
    private const val TIMEOUT=5000L
    private data class Pending(val did:IdentityDid,val started:Long)
    private data class Peer(var pending:Pending?=null,
        val values:MutableMap<IdentityDid,String> = linkedMapOf(),
        val conflicts:MutableSet<IdentityDid> = mutableSetOf(),
        var negative:Int=0,var pendingReplies:Int=0,var issues:Int=0,var tainted:Boolean=false)
    private fun peerId(s:String):String? {
        if(!s.matches(Regex("([0-9A-Fa-f]{3}|[0-9A-Fa-f]{8})")))return null
        val n=s.toLongOrNull(16)?:return null
        if(n>(if(s.length==3)0x7FFL else 0x1FFFFFFFL))return null
        return s.uppercase(Locale.ROOT)
    }
    fun review(input:String,kind:VehicleKind?=null):AutocomRecordedResult {
        fun reject(reason:String)=AutocomRecordedResult(AutocomRecordedOutcome.REJECTED,listOf(reason))
        if(input.length>TruckOfflineReview.MAX_INPUT)return reject("Слишком длинная запись")
        val lines=input.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        if(lines.size !in 1..128)return reject("Нужно от 1 до 128 строк")
        val peers=linkedMapOf<String,Peer>()
        var last=-1L
        for((i,line) in lines.withIndex()) {
            val t=line.split(Regex("\\s+"))
            fun bad(reason:String)=reject("Строка "+(i+1)+" · "+reason)
            if(t.size!=4)return bad("Неверный формат")
            val now=t[0].takeIf{it.matches(Regex("[0-9]{1,15}"))}?.toLongOrNull()?:return bad("Время")
            if(now<last)return bad("Нарушен порядок времени")
            last=now
            val key=peerId(t[1])?:return bad("Адрес")
            val raw=t[3]
            if(raw.length !in 2..518 || raw.length%2!=0 || !raw.matches(Regex("[0-9A-Fa-f]+")))return bad("HEX")
            val pdu=raw.chunked(2).map{it.toInt(16).toByte()}.toByteArray()
            fun u(j:Int)=pdu[j].toInt() and 255
            if(key !in peers && peers.size>=16)return bad("Слишком много адресов")
            val p=peers.getOrPut(key){Peer()}
            peers.values.forEach { node ->
                if(node.pending?.let{now-it.started>=TIMEOUT}==true){node.pending=null;node.issues++;node.tainted=true}
            }
            when(t[2]) {
                "TX" -> {
                    if(pdu.size!=3 || u(0)!=0x22)return bad("Допустим только записанный запрос одного DID")
                    val did=IdentityDid.entries.singleOrNull{it.number==((u(1) shl 8) or u(2))}
                        ?:return bad("DID вне списка идентификации")
                    if(p.pending!=null) {
                        // An overlapping request makes response attribution ambiguous.
                        return bad("Наложение запросов одного адреса")
                    }
                    if(p.tainted){p.issues++;continue}
                    p.pending=Pending(did,now)
                }
                "RX" -> {
                    val req=p.pending
                    if(req==null || p.tainted){p.issues++;p.tainted=true;continue}
                    when(val r=UdsIdentityDecoder.decode(req.did,pdu)) {
                        is IdentityReply.Negative -> {
                            if(r.reason==0x78){p.pendingReplies++}
                            else {p.negative++;p.pending=null}
                        }
                        is IdentityReply.Rejected -> {p.issues++;p.pending=null;p.tainted=true}
                        is IdentityReply.Value -> {
                            p.pending=null
                            val old=p.values.putIfAbsent(r.did,r.rawHex)
                            if(old!=null && old!=r.rawHex)p.conflicts.add(r.did)
                        }
                    }
                }
                else -> return bad("Направление")
            }
        }
        var partial=false
        var valid=0
        val rows=mutableListOf<String>()
        for((key,p) in peers) {
            if(p.pending!=null)p.issues++
            if(p.issues>0 || p.negative>0 || p.conflicts.isNotEmpty() || p.values.isEmpty())partial=true
            rows.add("Адрес "+key+" · точная модель не установлена")
            for((did,value) in p.values) {
                val id=String.format(Locale.ROOT,"%04X",did.number)
                if(did in p.conflicts || p.tainted)rows.add(id+" · "+did.titleRu+" · конфликт или потеря сопоставления, значение не принято")
                else {
                    valid++
                    // Values may be binary; no guessed character encoding or model lookup.
                    rows.add(id+" · "+did.titleRu+" · HEX "+value)

                }
            }
            if(kind!=null){
                val assessment=MiniIdentityPeerAssessments.assess(kind,p.values,p.issues==0&&!p.tainted&&p.conflicts.isEmpty())
                if(assessment.state!=MiniIdentityEvidenceState.INCONSISTENT&&IdentityDid.PART in p.values)
                    rows.addAll(assessment.candidates.reportLines())
                rows.addAll(assessment.reportLines())
            }
            rows.add("Отрицательных ответов: "+p.negative+" · Response Pending: "+p.pendingReplies+
                " · нарушений/пропусков: "+p.issues)
        }
        return AutocomRecordedResult(when {
            partial -> AutocomRecordedOutcome.PARTIAL
            valid>0 -> AutocomRecordedOutcome.DECODED
            else -> AutocomRecordedOutcome.UNRECOGNIZED
        },listOf("Адресов в записи: "+peers.size+" · согласованных DID: "+valid,
            "Ручная группировка запросов и ответов; тайм-аут 5000 мс условный. Модель и совместимость не подтверждены.")+rows)
    }
}
