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


// A line represents a pair already correlated by the operator. ISO-TP PDUs only.
// Nothing here opens a channel, converts a log into TX or selects a vehicle profile.
internal object MiniCanIdentity {
    const val example="7DF 22F810 7E8 62F81001\n7DF 22F810 7E9 62F81001\n7E0 22F197 7E8 62F19745434D\n7E1 22F197 7E9 62F19754434D"
    private val request=Regex("22[A-F0-9]{4}")
    private val response=Regex("(?:[A-F0-9]{2}){3,259}")
    private val normal=Regex("7E[89A-F]")
    private val fixed=Regex("18DA[A-F0-9]{4}")
    private val regulated=setOf(0xF400,0xF40C,0xF41C,0xF430,0xF431,0xF44E,0xF800,0xF810)
    private fun hex(n:Int)=n.toString(16).uppercase().padStart(2,'0')

    // Normal 11-bit OBD and normal fixed 29-bit diagnostic addressing.
    // The returned address is the response endpoint. Never infer engine or ABS from it.
    private fun peer(tx:String,rx:String,publicDid:Boolean):String? {
        if(normal.matches(rx)){
            val physical=hex(rx.toInt(16)-8)
            return rx.takeIf{tx==physical || (publicDid && tx=="7DF")}
        }
        if(!fixed.matches(rx))return null
        val tester=rx.substring(4,6)
        val node=rx.takeLast(2)
        if(tester==node || tester.toInt(16)>253 || node.toInt(16)>253)return null
        return rx.takeIf{tx=="18DA"+node+tester || (publicDid && tx=="18DB33F1" && tester=="F1")}
    }

    private fun data(did:Int,body:String):String? {
        val bytes=body.chunked(2).map{it.toInt(16)}
        fun word()=bytes[0]*256+bytes[1]
        return when(did){
            0xF810 -> if(bytes.size!=1)null else if(bytes[0]==1)
                "Регламентированная диагностика UDS · 01. Для различения WWH-OBD и OBDonUDS нужны данные машины."
                else "Код протокола 0x$body · не определён"
            0xF400,0xF800 -> {
                if(bytes.size!=4)return null
                val fields=(1..32).filter{n->bytes[(n-1)/8] and (0x80 shr ((n-1)%8))!=0}
                "Заявленные поля · "+fields.joinToString{hex(did+it)}.ifEmpty{"в маске нет установленных битов"}
            }
            0xF40C -> MiniIsuzuField.rpm(listOf(1,0x41,0x0C)+bytes)?.let{"Обороты двигателя · $it об/мин"}
            0xF41C -> bytes.singleOrNull()?.let{MiniObdIdentity.compliance(it)}
            0xF430 -> bytes.singleOrNull()?.let{"Прогревов после очистки · $it"}
            0xF431 -> if(bytes.size==2)"Пробег после очистки · "+word()+" км" else null
            0xF44E -> if(bytes.size==2)"Работа двигателя после очистки · "+word()+" мин" else null
            else -> null
        }
    }

    fun review(input:String):String {
        if(input.length !in 1..8192)return "Нужна запись до 8192 знаков."
        val lines=input.trim().lines()
        if(lines.size !in 1..64)return "Нужно от 1 до 64 строк."
        val results=linkedMapOf<String,MutableList<String>>()
        val seen=mutableSetOf<Pair<String,Int>>()
        for((i,raw) in lines.withIndex()){
            fun bad(reason:String)="Строка "+(i+1)+" · "+reason+". Проверьте запись."
            val parts=raw.trim().split(Regex("[ \\t]+"),limit=5)
            if(parts.size!=4 || parts.any{!it.matches(Regex("[a-fA-F0-9]+"))})return bad("нужны четыре поля HEX")
            val (tx,q,rx,pdu)=parts.map{it.uppercase(Locale.ROOT)}
            if(!request.matches(q) || !response.matches(pdu))return bad("ожидается один DID и полный ответ")
            val did=q.drop(2).toInt(16)
            val named=IdentityDid.entries.singleOrNull{it.number==did}
            if(named==null && did !in regulated)return bad("поле не входит в список")
            val key=peer(tx,rx,did in regulated) ?: return bad("адреса запроса и ответа не согласованы")
            if(results.keys.firstOrNull()?.length?.let{it!=key.length}==true)return bad("смешаны форматы CAN")
            if(!seen.add(key to did))return bad("повтор поля для одного адреса")
            val text=when {
                pdu.length==6 && pdu.startsWith("7F22") -> if(pdu=="7F2278")"Ожидание · нет итогового ответа"
                    else "Отрицательный ответ · NRC "+pdu.takeLast(2)
                !pdu.startsWith("62"+q.drop(2)) || pdu.length==6 -> return bad("не совпали сервис или идентификатор")
                named!=null -> {
                    val bytes=pdu.chunked(2).map{it.toInt(16).toByte()}.toByteArray()
                    val value=UdsIdentityDecoder.decode(named,bytes) as? IdentityReply.Value
                        ?: return bad("неверное поле идентификации")
                    val ascii=if(named in setOf(IdentityDid.PART,IdentityDid.SYSTEM_NAME,IdentityDid.SUPPLIER,
                        IdentityDid.SOFTWARE_NUMBER,IdentityDid.HW))OfflineIdentityReview.printableAscii(value.rawHex) else null
                    named.titleRu+" · "+if(ascii.isNullOrBlank())"HEX "+value.rawHex else "ASCII "+ascii
                }
                else -> data(did,pdu.drop(6)) ?: return bad("неверная длина данных")
            }
            results.getOrPut(key){mutableListOf()}.add(q.drop(2)+" · "+text)
        }
        return buildList{
            add("Адресов ответа · "+results.size+" · пар в записи · "+seen.size)
            for((id,fields) in results){
                add("\nCAN "+id+" · "+(if(id.length==3)"11" else "29")+" бит")
                addAll(fields)
            }
            add("\nАдрес и ответ относятся к записи. Модель блока и наличие ошибок не установлены.")
        }.joinToString("\n")
    }
}
