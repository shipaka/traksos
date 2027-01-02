package ru.traksos.minidiagnostic

import java.io.File
import java.io.OutputStream
import java.util.UUID

/** Visible model families. Aliases help find a series, never infer a vehicle
 * year, a CAN speed or an address. Only documented configurations can start. */
internal enum class MiniFieldKind(val make:String,val model:String,private val aliases:String) {
    ELF("Isuzu","ELF · N-серия","элф эльф n series nlr nmr nnr npr nqr nps nrr 4hk1 4jj1"),
    FORWARD("Isuzu","Forward · F-серия","форвард f series fsr fvr ftr 4hk1 6hk1 cummins камминз b6.7"),
    GIGA("Isuzu","Giga","гига cyz exz cxy 6wg1"),
    NOVUS("Daewoo","Novus","tata daewoo дэу новус деу дэву");

    val title:String get()=make+" · "+model
    val warning:String get()=when(this){
        NOVUS -> "На Ultra Novus с колодкой ABS D-Basic по схеме DE/DV контакты 8 и 5 отведены под K и L, массы — 12 и 13. Прямой OBD-кабель к такой колодке не подключайте. Если схема неизвестна, остановитесь."
        ELF -> MiniIsuzuField.warning
        FORWARD -> "Для Forward с J1708, K-line или разъёмом DLC20 этот способ не подходит. Подтвердите OBD по CAN на 6/14 по схеме машины."
        else -> "Если диагностика двигателя идёт по K-line или назначение контактов неизвестно, этот способ не подходит."
    }
    fun matches(query:String):Boolean {
        val labels=title.lowercase()+" "+aliases
        return query.lowercase().trim().split(Regex("\\s+")).all{word->
            labels.contains(word) || aliases.split(' ').any{alias->
                alias.length>=3 && word.startsWith(alias) && word.drop(alias.length).firstOrNull()?.isDigit()==true}
        }
    }

    /** The base entry always uses the same verified direct OBD path.
     * Only the additional, different manufacturer or cable paths vary. */
    fun choices(groups:List<DriverFamily>):List<Pair<String,MiniDriverPlan>> {
        val result=mutableListOf<Pair<String,MiniDriverPlan>>()
        fun exact(model:String,year:Int,label:String) {
            val p=groups.asSequence().flatMap{it.plans[year].orEmpty().asSequence()}
                .singleOrNull{it.truck?.make==make && it.truck?.model==model && it.current()} ?: return
            result.add(label to p)
        }
        when(this){
            ELF -> {
                exact("N series",2011,"2011 · 4HK1TS")
                if(groups.any { "N series" in it.group.exactModels })
                    result.add(MiniIsuzuTk4.option to MiniDriverPlan.tk4())
                if(groups.any{g->g.plans[2021].orEmpty().any{it.truck?.model=="N series" && it.primary.singleOrNull() is MiniDriverStep.Network}})
                    exact("N series",2021,"2021 · NQR / NRR бензин PSI · США / Канада")
                else exact("NQR",2021,"2021 · NQR бензин PSI · США / Канада")
            }
            FORWARD -> {
                exact("F series",2016,"2016 · 4HK1")
                result.add(MiniFieldNetwork.ISUZU_F_B67.equipment to MiniDriverPlan.isuzuFNetwork())
            }
            else -> Unit
        }
        val label=if(this==FORWARD)"Двигатель · OBD по CAN, включая совместимые 6HK1" else "Двигатель · OBD по CAN"
        result.add(label to MiniDriverPlan.field(this))
        return result
    }
    companion object {
        fun models(make:String)=entries.filter{it.make==make}
        fun brands(regular:Collection<TruckCandidate>):List<TruckCandidate> =
            regular+entries.map{it.make}.distinct().filter{make->regular.none{it.maker==make}}.map{make->
                TruckCandidate(make,models(make).map{it.model})
            }
        fun matchBrand(make:String,q:String)=miniMakeTerms(make).contains(q.trim(),true) ||
            (make=="Daewoo" && "tata daewoo дэу деу дэву новус novus".contains(q.trim(),true)) ||
            (make=="Isuzu" && "исузу исудзу изузу".contains(q.trim(),true))
    }
}

/** Local, per button press. Never a VIN, alias or stable vehicle identity. */
internal class MiniFieldVisit private constructor(val group:String) {
    val id="V"+UUID.randomUUID().toString().take(8).uppercase()
    fun journalLabel(label:String)="VISIT_"+id+"_"+group+" · "+label
    companion object {
        fun start(plan:MiniDriverPlan):MiniFieldVisit? {
            require(plan.current())
            if(plan.isTk4)return MiniFieldVisit(MiniIsuzuTk4.id)
            MiniFieldNetwork.from(plan)?.let{return MiniFieldVisit(it.name)}
            plan.fieldKind?.let{return MiniFieldVisit(it.name)}
            val truck=plan.truck ?: return null
            return when(MiniIsuzuField.fieldProfile(truck)){
                CdpBtBenchProfile.ISUZU_N_ENGINE -> MiniFieldVisit("ISUZU_N_2011")
                CdpBtBenchProfile.ISUZU_F_ENGINE -> MiniFieldVisit("ISUZU_F_2016")
                else -> null
            }
        }
        const val header="attempt,vehicle,mode,session_result,iso_can,pid_mask,stored,pending,check_lamp,ecu_count,rpm,field_reply"
        private val start=Regex("""START UTC_EPOCH_MS=[0-9]+ MODE=(obdCan|fieldRead|j1939pilot)""")
        private val end=Regex("""[0-9]+ END ([A-Z0-9_]{1,64}) .*\| SELECTED VISIT_(V[A-F0-9]{8})_([A-Z0-9_]{1,32}) · .+""")
        private val tag=Regex("""[0-9]+ EVENT ([A-Z0-9_]{1,64})""")
        private val networkGroups=MiniFieldNetwork.entries.map{it.name}.toSet()
        private val groups=MiniFieldKind.entries.map{it.name}.toSet()+networkGroups+setOf("ISUZU_N_2011","ISUZU_F_2016",MiniIsuzuTk4.id)
        /** Bounded index only. Missing data stays blank. Never copy free text, TX or RX. */
        fun row(lines:List<String>):String? {
            val mode=start.matchEntire(lines.firstOrNull() ?: return null)?.groupValues?.get(1) ?: return null
            val result=end.matchEntire(lines.last())?.groupValues ?: return null
            if(result[3] !in groups || lines.drop(1).any{it.startsWith("START ")})return null
            if((mode=="j1939pilot")!=(result[3] in networkGroups))return null
            if(result[3]=="ISUZU_F_B67" && lines.count{tag.matchEntire(it)?.groupValues?.get(1)=="ISUZU_B67_HDOBD_TYPE_II_CONFIRMED"}!=1)return null
            if(mode=="fieldRead" && result[3] !in setOf("ISUZU_N_2011","ISUZU_F_2016",MiniIsuzuTk4.id))return null
            val tags=lines.mapNotNull{tag.matchEntire(it)?.groupValues?.get(1)}
            if(result[3]==MiniIsuzuTk4.id){
                if(mode!="fieldRead" || tags.count{it==MiniIsuzuTk4.confirmed}!=1 ||
                    tags.count{it=="FIELD_PROFILE_"+MiniIsuzuTk4.id}!=1)return null
                val reply=tags.filter{it in setOf("TK4_C0253_REPLY","TK4_EMPTY_REPLY","TK4_UNKNOWN_REPLY")}.singleOrNull()
                val ok=result[1]=="SPP_CONNECTED" && tags.count{it=="TK4_CLOSED"}==1 &&
                    "TK4_CLOSE_FAILED" !in tags && tags.count{it=="TK4_LIST_REQUEST"}==1
                val state=when{
                    !ok -> "INCOMPLETE"
                    reply=="TK4_C0253_REPLY" -> "C0253"
                    reply=="TK4_EMPTY_REPLY" -> "EMPTY"
                    else -> "UNKNOWN"
                }
                return listOf(result[2],result[3],mode,result[1],"","","","","","","",state).joinToString(",")
            }
            fun read(prefix:String,pattern:String)=tags.filter{it.startsWith(prefix)}
                .singleOrNull()?.removePrefix(prefix)?.takeIf{it.matches(Regex(pattern))}.orEmpty()
            val channel=read("OBD614_CAN_","(11|29)_(250|500)").replace('_','-')
            val lamp=read("FIELD_OBD_LAMP_","(ON|OFF)_[0-9]{1,3}")
            val rpm=read("FIELD_OBD_RPM_VALUE_","[0-9]{1,5}(_(25|5|75))?").replace('_','.')
            val reply=when {
                "FIELD_NO_DATA" in tags -> "NO_DATA"
                "FIELD_ID_REPLY" in tags -> "ID_REPLY"
                "FIELD_UNKNOWN" in tags -> "UNKNOWN"
                "FIELD_CLOSE_OK" in tags -> "CLOSED"
                else -> ""
            }
            return listOf(result[2],result[3],mode,result[1],channel,
                read("FIELD_OBD_PID_MASK_","[0-9A-F]{8}"),read("OBD614_STORED_","[0-9]{1,3}"),
                read("OBD614_PENDING_","[0-9]{1,3}"),lamp.substringBefore('_'),
                lamp.substringAfter('_',""),rpm,reply).joinToString(",")
        }
        fun readSession(file:File):List<String>{
            if(file.length() !in 1L..AutocomLocalJournal.MAX_BYTES.toLong())return emptyList()
            return file.bufferedReader(Charsets.UTF_8).useLines{stream->
                stream.filter{it.startsWith("START ") || " EVENT " in it || " END " in it}.toList()
            }
        }
        fun write(out:OutputStream,files:List<File>){
            fun writeLine(value:String){out.write((value+"\n").toByteArray(Charsets.UTF_8))}
            writeLine(header)
            for(file in files)row(readSession(file))?.let{writeLine(it)}
        }
    }
}
