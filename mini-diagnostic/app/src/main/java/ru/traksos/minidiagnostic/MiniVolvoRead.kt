package ru.traksos.minidiagnostic

import java.io.IOException
import java.io.InputStream
import java.util.Locale

/** A model/year is a menu filter, never proof of a pinout. Standard requests have no Volvo vehicle. */
internal object MiniVolvoRead {
    // Publication years are picker keys. Require the matching X01 harness and edition.
    private data class Edition(val year:Int,val models:Set<String>,val mids:Set<Int>,val wiring:String)
    // TSP175664 (08.2002), XA p. 74 (X01/2-3) and component list p. 154. Use only roles on XA
    // with corresponding SAE J1587 FEB2002 Table 1 assignments and R15 profiles.
    // A14, A13B, A12/A21, A03, A34B, A16, A15, A36 and the XA branches A17,
    // A20, A22, A31 and A27 (VECU, IMMO, FMS, alarm and lighting). No retarder inferred from A13C.
    // https://www.scribd.com/document/333840946/Fh12-Veri-Hatti-Ariza-Tespi-di
    // https://manuals-free.com/uploads/files/2023-02/1675763437_tsp175664-wiring-diagram-fm9-fm12-fh12-version2-en.pdf#page=76
    // https://cdn.hackaday.io/files/18651797964384/SAE%20J1587%20%282002%20Standard%29.pdf#page=3
    private val tsp175664=Edition(2002,setOf("FM9","FM12","FH12"),setOf(128,130,136,140,144,146,150,163,203,214,216,232,249),
        "Version 2, схема TSP175664 (XA, с. 74)")
    // Volvo Group 37, 20 037631 (09.2005), XA T3018732 p. 88, X01 at 0 C.
    // A14, A13, A12/A21, A03, A17, A34, A16, A20, A22, A31, A27, A15, A36.
    // Cross-check the Volvo-8 MID list. Keep the existing FH12 plan separate.
    // https://trucksservice.narod.ru/truck/volvo/FH12.pdf#page=90
    // https://fuseandrelay.com/wp-content/uploads/2023/03/FH-FM-12.pdf#page=178
    // https://carmod.ru/files/Heavy%20Duty%20Coverage_OverSeas_20101209.pdf#page=69
    // https://pt.scribd.com/document/338249694/Datalink-Poster-Later-V2
    // NH12 appears separately on the cover. CHID limits are for FM/FH only.
    private val version2005=Edition(2005,setOf("FM9","FM12","FH16","NH12","NH"),
        setOf(128,130,136,140,144,146,150,163,203,214,216,232,249),
        "Version 2, схема 20 037631 (XA, с. 88, T3018732)")
    // Volvo Group 37, XA and component/MID cross-index, printed pages.
    // 09.2007, 20177893 pp. 107/119 and 09.2008, 20160445 pp. 114/127.
    // https://cargeek.live/docs/Volvo_FH_FM_Wiring_Diagram.pdf#page=121
    // https://studylib.net/doc/25968240/wiring-diagram-ver.02-chid-a-678743-
    // X01 on the later V2 harness: https://pt.scribd.com/document/338249694/Datalink-Poster-Later-V2
    // 06.2009, FM/FH 20186030 pp. 127/139, XA drawing T3028729. Both copies
    // agree on A, D, E and CKD. Exclude B and W because their CHID thresholds differ.
    // https://fr.scribd.com/document/472121151/20186030-Wiring-Diagram-FM-FH-pdf
    // https://www.scribd.com/document/155359923/FM-FH-Seme-Elektrike
    // Independent allowlist shared by these three editions. 204, 206, 238 and 248
    // have no R15 profile. A component index alone cannot supply adapter commands.
    private val v2Mids=setOf(128,130,136,140,141,142,144,146,150,163,166,179,184,203,
        214,216,219,220,222,223,231,232,249)
    // 09.2010, FM 88956890 pp. 121/133 and FH 88956883 pp. 122/134, XA drawing T3028729.
    // https://www.todomecanica.com/component/k2/download/1426_9d54eab50275dba7a08fb920a317b912.html#page=123
    // https://pdfcoffee.com/88956883-wiring-diagram-fh-1-pdf-pdf-free.html
    // 07.2013, PC04 only. Both editions show X01 at XA:0 C, drawing T3028729.
    // FH 89061969 pp. 120/133, FM 89062069 pp. 118/131. No MID 142 or 233.
    // https://voyager-77.ru/wp-content/uploads/2024/01/89061969-Wiring-Diagram-FH-EN.pdf#page=124
    // https://pdfcoffee.com/wiring-diagram-fm-pc04-july-2013-chida749974ampb664039-pdf-free.html
    private val laterMids=setOf(128,130,136,140,141,144,146,150,163,166,179,184,203,
        214,216,219,220,222,223,231,232,249)
    private val x01=listOf(
        tsp175664,
        version2005,
        Edition(2007,setOf("FH","FM","FH13","FH16","FM9","FM13","FM62R","FM64R","FM64","8X4"),v2Mids,
            "Version 2, схема 20177893 (XA, с. 107), CHID от A652195, B486535, E735697 или CKD875563"),
        Edition(2008,setOf("FH","FM","FH13","FH16","FM9","FM11","FM13"),v2Mids,
            "VAL-BAS4 / VAL-CHD2, схема 20160445 (XA, с. 114), CHID от A678743, B532897 или CKD882147"),
        Edition(2009,setOf("FH","FM","FH13","FH16","FM9","FM11","FM13","FM62R","FM64R","FM64","8X4","FM104"),v2Mids,
            "схема 20186030 (XA, с. 127), CHID от A689836, D131669, E750419 или CKD887300. "+
                "Для шасси B и W не применять. В изданиях различаются границы номеров"),
        Edition(2010,setOf("FH","FH13","FH16"),laterMids,
            "FH, схема 88956883 (XA, с. 122), CHID от A698436, B564590 или CKD891518, для W от W100620 до W754005"),
        Edition(2010,setOf("FM","FM11","FM13","330"),laterMids,
            "FM, схема 88956890 (XA, с. 121), CHID от A698436, B564590 или CKD891518, для W от W100620 до W754005"),
        Edition(2013,setOf("FH","FH13","FH16"),laterMids,
            "FH PC04 со старым жгутом, схема 89061969 (XA, с. 120), CHID от A749973 или B664026. Для FH4 не подходит"),
        Edition(2013,setOf("FM","FM11","FM13"),laterMids,
            "FM PC04 со старым жгутом, схема 89062069 (XA, с. 118), CHID от A749974 или B664039. Для FM4 не подходит")
    )
    // Engine sheets CO of the matching XA editions from 2007. Alternative engine labels
    // are explicit catalogue keys. Never infer a wiring edition from a prefix.
    // https://www.scribd.com/document/429967426/volvo-fh-13
    // https://www.emanualonline.com/trucks/volvo/fm-models/volvo-fm-truck-wiring-diagram-service-manual-access-september-2010-emo-236413
    // https://pdfcoffee.com/wiring-diagram-fh-pc04-july-2013--pdf-free.html
    private fun engineCheck(v:MiniSelectedRead):String {
        val rigid=when(v.model) {
            "FM62R" -> "FM62R 6×2"
            "FM64","FM64R" -> "FM64R 6×4"
            "FM104" -> "FM104R 10×4"
            "8X4" -> "FM84R 8×4"
            else -> null
        }
        if(rigid!=null){
            val engine=if(v.year==2007)"FM-400 с D13A400, 294 кВт" else "FM-460 с D13C460, 345 кВт"
            return " Только шасси $rigid, $engine Евро-5. Сверьте полное обозначение. Исключить FMX."
        }
        val engine=when(v.model) {
            "330" -> return " Только FM 330 4×2 D11C330 Евро-5, 243 кВт. Не для VM 330."
            "NH" -> return " Только NH12 D12D по схеме NH12."
            "FM9" -> if(v.year==2005)"D9A" else if(v.year>=2007)"D9B" else return ""
            "FM12","NH12" -> if(v.year==2005)"D12D" else return ""
            "FH16" -> when(v.year){
                2005 -> "D16C"
                2007,2008 -> "D16C4 или D16E"
                else -> "D16C4, D16E или D16G Евро-5"
            }
            "FM11" -> if(v.year==2008)"D11B" else "D11A, D11B или D11C Евро-5"
            "FM13","FH13" -> if(v.year<=2008)"D13A или D13B" else "D13A, D13B или D13C Евро-5"
            else -> return ""
        }
        val chassis=if(v.year==2005 && v.model!="NH12")" CHID от A610059 или B411901." else ""
        return " Для "+v.model+" с двигателем "+engine+"."+chassis
    }
    private fun x01Edition(v:MiniSelectedRead)=x01.singleOrNull{v.make=="Volvo" && v.year==it.year && v.model in it.models}
    // Brazil TSP135717 (01.2000), group 281 p.6, and TSP134367, group 200 p.7.
    // Separate DC harness, never inherit the later X01 allowlist.
    private val d12c=setOf("FM12","FH12","NH12","NH")
    // Volvo Group 28, 20 024405. On these installations the only
    // document-backed request is EECU (MID 128) via the 8-pin DC socket.
    private val dcEngines=buildMap {
        put("FM7", (1998..2001) to "FM7 D7C")
        put("FM10",(1998..2001) to "FM10 D10B")
        for(key in listOf("FL6","FL608","FL611","FL612","FL614","FL616"))
            put(key,(2000..2000) to "FL6 D6B 220, 162 кВт, АКПП, до августа 2000 включительно. Исключить TD и D6A")
    }
    private fun dcEngine(v:MiniSelectedRead)=dcEngines[v.model]?.takeIf{v.make=="Volvo" && v.year in it.first}?.second
    private fun dcOnly(v:MiniSelectedRead)=isD12c(v) || dcEngine(v)!=null
    private fun isD12c(v:MiniSelectedRead)=v.make=="Volvo" && v.year==2000 && v.model in d12c
    val batches=buildMap<String,Set<Int>> {
        put("FH12",setOf(2005))
        put("FM12",setOf(1998,1999))
        put("FE",setOf(2006,2007))
        for((key,dc) in dcEngines)put(key,dc.first.toSet())
        for(model in d12c)put(model,get(model).orEmpty()+2000)
        for(edition in x01)for(model in edition.models)put(model,get(model).orEmpty()+edition.year)
    }
    private val manual=mapOf("FM" to setOf(2012))
    private val late=mapOf("FH" to setOf(2019),"FH4" to setOf(2019))

    fun offered(make:String,model:String,year:Int?):Boolean {
        if(make!="Volvo")return false
        return listOf(batches,manual,late).any{map->map[model]?.let{year==null || year in it}==true}
    }

    // Catalogue examples from R15. Absence from a list does not imply absence from a truck.
    fun listed(v:MiniSelectedRead):Set<Int> = when(v.make+" "+v.model+" "+v.year){
        "Volvo FM12 1999" -> setOf(171)
        "Volvo FM12 1998" -> setOf(128,136,171,222,223,163,203,144,150)
        // A13 TECU on XA T3018732. Retain the existing FH12-only list for the other roles.
        "Volvo FH12 2005" -> setOf(128,130,136,222,140,146,223,163,232,219,249,214,203,184,179,216,142,250,231,166,144,150)
        "Volvo FM 2012" -> setOf(128,233,136,222,140,146,223,163,232,219,249,214,203,141,184,179,216,220,231,166,144,150)
        "Volvo FE 2006","Volvo FE 2007" -> setOf(128,233,136,140,163,249,214,184,179,216,220,144,150)
        else -> if(dcOnly(v))setOf(128) else x01Edition(v)?.mids.orEmpty()
    }

    fun wiring(v:MiniSelectedRead)=dcEngine(v)?.let{
        "Только $it. Схема Volvo 20 024405. Проверьте 8-контактную DC и кабель. "+
            "J1708, EB25 → DC2, EB26 → DC3. Только двигатель MID 128. Исключить 4/7, X01 и OBD-16."
    } ?: if(isD12c(v))
        (if(v.model=="NH")"Сверьте NH12. " else "")+"Только D12C, бразильская схема TSP135717 от 01.2000. Сверьте кабель Volvo на 8 контактов для DC, "+
        "линии EB25 → DC2 (A) и EB26 → DC3 (B). Только двигатель MID 128. Не для X01 или OBD-16."
    else x01Edition(v)?.let{
        "Только ${it.wiring}.${engineCheck(v)} Сверьте исполнение и кабель для разъёма X01 на 8 контактов, пара 2/3. "+
            "Год выпуска сам по себе не определяет схему. Для 16-контактного разъёма этот вариант не подходит."
    } ?: when(v.model){
        "FE" -> "Для X43 по схеме FE 89046088 выводы 12 (A) и 13 (B) относятся к J1587. Проверьте редакцию и кабель. Это не выбор CAN."
        "FM12" -> "Для D12C по TSP135717 — DC 2 (A) и 3 (B). Сверьте исполнение и переходник Volvo 8 pin."
        "FH12" -> if(v.year==2005)"FH12 D12D с X01, 2 (A) и 3 (B). Для коробки A13 нужна схема 20 037631, XA, CHID от A610059 или B411901. Сверьте шасси."
            else "На X01 Version 2 по TSP175664 используются 2 (A) и 3 (B). На D12C по TSP135717 — DC 2 (A) и 3 (B). Сверьте исполнение."
        else -> "Проверьте назначение A и B и переходник по схеме именно этого шасси."
    }

    fun routes(v:MiniSelectedRead):List<Routes15.Path> {
        if(!offered(v.make,v.model,v.year) || v.system!=null)return emptyList()
        if(dcOnly(v))return Routes15.ALL.filter{it.legacy() && it.mid==128 && it.key=="J80" && it.profiles.isNotBlank()}
        val edition=x01Edition(v)
        if(edition!=null)return Routes15.ALL.filter{it.legacy() && it.mid in edition.mids && it.profiles.isNotBlank()}
        val legacy=v.year !in late[v.model].orEmpty()
        return Routes15.ALL.filter { it.legacy()==legacy }
    }

    class Request(val truck:MiniSelectedRead?,val key:String,val direct:Boolean=false,
                  val d4:Boolean=false,val detail:Boolean=false) {
        val route=Routes15.get(key)
        init {
            if(truck==null)require(route in Routes15.SAE && !direct && !d4 && !detail)
            else require(route in routes(truck))
            require(!d4 || (key=="J88" && !direct && route.tableD4!=null))
            require(!detail || (route.legacy() && !direct))
        }
        val mode=if(direct)"Без идентификации" else "С идентификацией"
        val title=route.title()+" · "+route.channel().substringBefore(" · ")+
            (if(d4)" · D4" else "")+(if(detail)" · PID 195" else "")
        val standard get()=truck==null
        val label=(truck?.label ?: "SAE J1587")+" · "+title+" · "+mode
        fun events()=if(standard)listOf("SAE1587_CABLE_POWER_CONFIRMED","SAE1587_ROUTE_"+key,"SAE1587_WITH_ID") else buildList {
            add("VOLVO_CABLE_POWER_CONFIRMED")
            add("VOLVO_ROUTE_"+key.uppercase(Locale.ROOT))
            add(if(direct)"VOLVO_DIRECT" else "VOLVO_WITH_ID")
            if(d4)add("VOLVO_EBS_D4_V498")
            if(detail)add("VOLVO_PID195")
        }
        fun matches(events:List<String>,selection:String)=
            events==this.events() && selection==label &&
                (if(truck==null)route in Routes15.SAE else route in routes(truck))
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
        val prefix=if(req.standard)"SAE1587_" else "VOLVO_"
        val block=MiniScanBlock(prefix+req.key.uppercase(Locale.ROOT),req.title+" · "+req.mode,codes,complete,
            responded=responded,linkOnly=false,readNote=if(complete)null else message.take(240))
        event(prefix+r.state)
        if(r.table)event(prefix+if(codes.isEmpty())"TABLE_EMPTY" else "TABLE_CODES")
        if(r.closed)event(prefix+"CLOSED")
        return MiniBenchResult(outcome,message,transportIssue=r.fatal,blocks=listOf(block))
    }
}
