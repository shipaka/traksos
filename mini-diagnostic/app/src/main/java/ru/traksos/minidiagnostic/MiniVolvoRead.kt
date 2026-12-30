package ru.traksos.minidiagnostic

import java.io.IOException
import java.io.InputStream
import java.util.Locale

/** Manual candidates only. A model/year is a menu filter, never proof of a pinout. */
internal object MiniVolvoRead {
    private val early=setOf("FH","FH12","FH13","FH16","FM","FM7","FM9","FM10","FM11",
        "FM12","FM13","FMX","FL","FL6","FL7","FL10","FL12","FE","NH","NH12")
    private val late=setOf("FH","FH13","FH16","FH Aero","FH16 Aero","FM","FM11","FM13","FMX")

    fun offered(make:String,model:String,year:Int?)=make=="Volvo" &&
        ((model in early && (year==null || year in 1995..2013)) ||
         (model in late && (year==null || year in 2013..2026)))

    // Catalogue examples from R15. Absence from a list does not imply absence from a truck.
    fun listed(v:MiniSelectedRead):Set<Int> = when(v.make+" "+v.model+" "+v.year){
        "Volvo FM12 1998" -> setOf(128,136,171,222,223,163,203,144,150)
        "Volvo FH12 2005" -> setOf(128,136,222,140,146,223,163,232,219,249,214,203,184,179,216,142,250,231,166,144,150)
        "Volvo FM 2012" -> setOf(128,233,136,222,140,146,223,163,232,219,249,214,203,141,184,179,216,220,231,166,144,150)
        "Volvo FE 2006","Volvo FE 2007" -> setOf(128,233,136,140,163,249,214,184,179,216,220,144,150)
        else -> emptySet()
    }

    fun wiring(v:MiniSelectedRead)=when(v.model){
        "FE" -> "Для X43 по схеме FE 89046088 выводы 12 (A) и 13 (B) относятся к J1587. Проверьте редакцию и кабель. Это не выбор CAN."
        "FH12","FM12","FM9" -> "На X01 Version 2 по TSP175664 используются 2 (A) и 3 (B). На D12C по TSP135717 — DC 2 (A) и 3 (B). Сверьте исполнение."
        else -> "Проверьте назначение A и B и переходник по схеме именно этого шасси."
    }

    fun routes(v:MiniSelectedRead):List<Routes15.Path> {
        if(!offered(v.make,v.model,v.year) || v.system!=null)return emptyList()
        val legacy=v.model in early && v.year in 1995..2013
        val can=v.model in late && v.year in 2013..2026
        return Routes15.ALL.filter { if(it.legacy())legacy else can }
    }

    class Request(val truck:MiniSelectedRead,val key:String,val direct:Boolean=false,
                  val d4:Boolean=false,val detail:Boolean=false) {
        val route=Routes15.get(key)
        init {
            require(route in routes(truck))
            require(!d4 || (key=="J88" && !direct && route.tableD4!=null))
            require(!detail || (route.legacy() && !direct))
        }
        val mode=if(direct)"Без идентификации" else "С идентификацией"
        val title=route.title()+" · "+route.channel().substringBefore(" · ")+
            (if(d4)" · D4" else "")+(if(detail)" · PID 195" else "")
        val label=truck.label+" · "+title+" · "+mode
        fun events()=buildList {
            add("VOLVO_CABLE_POWER_CONFIRMED")
            add("VOLVO_ROUTE_"+key.uppercase(Locale.ROOT))
            add(if(direct)"VOLVO_DIRECT" else "VOLVO_WITH_ID")
            if(d4)add("VOLVO_EBS_D4_V498")
            if(detail)add("VOLVO_PID195")
        }
        fun matches(events:List<String>,selection:String)=
            events==this.events() && selection==label && route in routes(truck)
    }

    fun labels(input:InputStream):Map<String,String> = input.bufferedReader(Charsets.UTF_8).useLines { rows ->
        rows.associate { line -> line.substringBefore('\t') to line.substringAfter('\t') }
    }

    // CDP+ may prefix the first text record with ENQ, CR or LF. Never join two lines.
    class Line {
        private val data=StringBuilder()
        fun feed(bytes:ByteArray):String? {
            for((i,b) in bytes.withIndex()){
                val c=b.toInt()
                if(data.isEmpty() && (c==5 || c==10 || c==13))continue
                if(c==13){
                    check(bytes.drop(i+1).all { it.toInt()==10 || it.toInt()==13 })
                    return data.toString()
                }
                check((data.isNotEmpty() || c==42) && c in 32..126 && data.length<16384)
                data.append(c.toChar())
            }
            return null
        }
    }

    /** The caller owns the SPP lease, the byte journal, cancellation and all I/O. */
    fun run(req:Request,labels:Map<String,String>,ask:(String,Long)->String,
            event:(String)->Unit,progress:(String)->Unit):MiniBenchResult {
        var stage=""
        val r=VolvoField.read(req.key,req.direct,req.d4,req.detail,{cmd->
            try {
                ask(cmd,if(cmd.startsWith("*66") || cmd.startsWith("*608"))10000L else 5000L)
            }catch(e:InterruptedException){
                Thread.currentThread().interrupt()
                throw IOException("Чтение остановлено",e)
            }
        },{name,_->
            if(stage!=name){stage=name;progress(name)}
        },labels)
        val complete=r.table && r.identified && r.closed && !r.fatal && r.warnings.isEmpty()
        val responded=r.identified || r.table || r.state.startsWith("NRC_")
        val outcome=when{
            r.fatal -> MiniBenchOutcome.FAILED
            r.table -> MiniBenchOutcome.SPP_CONNECTED
            r.state in setOf("ID_TIMEOUT","DTC_TIMEOUT") -> MiniBenchOutcome.SPP_NO_ECU_DATA
            else -> MiniBenchOutcome.FAILED
        }
        val summary=when{
            !r.table -> "Ошибки не прочитаны. "+r.note
            r.faults.isNotEmpty() -> "Получено записей · "+r.faults.size
            else -> "В полученной таблице нет записей."
        }
        val message=buildList {
            add(summary)
            if(r.table && r.note.isNotBlank())add(r.note)
            if(req.direct)add("Блок не идентифицирован. Адрес выбран вручную.")
            if(req.d4 && r.table)add("EBS D4 · "+r.extension)
            addAll(r.warnings)
            if(r.table && !complete)add("Результат неполный.")
            addAll(r.faults)
        }.distinct().joinToString("\n")
        val codes=r.faults.map { it.lineSequence().take(2).joinToString(" · ") }
        val block=MiniScanBlock("VOLVO_"+req.key.uppercase(Locale.ROOT),req.title+" · "+req.mode,codes,complete,
            responded=responded,linkOnly=!r.table,readNote=if(complete)null else message.take(240))
        event("VOLVO_"+r.state)
        if(r.table)event(if(codes.isEmpty())"VOLVO_TABLE_EMPTY" else "VOLVO_TABLE_CODES")
        if(r.closed)event("VOLVO_CLOSED")
        return MiniBenchResult(outcome,message,transportIssue=r.fatal,blocks=listOf(block))
    }
}
