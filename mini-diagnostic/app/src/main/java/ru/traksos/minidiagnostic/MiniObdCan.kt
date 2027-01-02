package ru.traksos.minidiagnostic

/** These are candidates for a direct, documented J1962 connection. None constitutes
 * a model-wide service guarantee. One field capture supplies the CDP grammar.
 * Pinouts, model restrictions and sources: docs/PROJECT_MAP.md, #447.
 */
internal enum class MiniObdVehicle(val title:String,val check:String,val expected:String?=null,
    private val requiredKbps:Int?=null) {
    ACTROS("Mercedes-Benz Actros MP3","Исполнение MP3 с EOBD CAN. В записи Autocom получены оба списка при 29 бит, 250 кбит/с. Проверьте колодку своего шасси."),
    FAW_J7("FAW J7 LNG","Китай, двигатель CA6SM4-53E61, CAN1. Дизель и CAN2 исключены.","29-500"),
    FAW_J6V("FAW J6V LNG","Китай, двигатель CA6SM4, CAN1. Дизель и CAN2 исключены.","29-500"),
    VOLVO_VN("Volvo VN","США / Канада, VECU4 с двигателем Volvo и OBD13 либо VN(4) по схеме 12.2025."),
    VOLVO_VHD("Volvo VHD","США / Канада, VECU4 с двигателем Volvo, OBD13."),
    VOLVO_VAH("Volvo VAH","США / Канада, VECU4 с двигателем Volvo, OBD13."),
    MACK_PI("Mack Pinnacle (PI)",MACK_HD,requiredKbps=500),
    MACK_AN("Mack Anthem (AN)",MACK_HD,requiredKbps=500),
    MACK_GR("Mack Granite (GR)",MACK_HD,requiredKbps=500),
    MACK_LR("Mack LR",MACK_HD,requiredKbps=500),
    MACK_TE("Mack TerraPro (TE)",MACK_HD,requiredKbps=500),
    MACK_MD6("Mack MD6",MACK_MD),
    MACK_MD7("Mack MD7",MACK_MD),
    VOLVO_V5("Volvo VN / VHD / VAH · VECU5","США / Канада, 2021–2024. VECU5, дизель Volvo D11 или D13, 16-контактный OBD13. Исключены Cummins и электромобили.",requiredKbps=500),
    MACK_V4("Mack · VECU4","США / Канада. Дизель Mack MP7 или MP8 с OBD13. Pinnacle, Granite, TerraPro 2013–2020, LR 2016–2020, Anthem 2018–2020. Исключены Cummins, газ и электроисполнения.",requiredKbps=500),
    DAILY_12("IVECO Daily · 2012","Европа, дизель 110 л.с., 2012. Подтвердите EOBD CAN по документам машины. FMS не подтверждает чтение ошибок.","29-250"),
    MASTER_M9T("Renault Master III · 2012","Дизель M9T 150 л.с., 2012. Не выбирать для Master II.","11-500"),
    JUMPER_13("Citroën Jumper · 2013","2.2 HDi 115 л.с., Euro 5, 2013. Схема без сажевого фильтра. При наличии фильтра сверьте распиновку по отдельной документации.","29-500"),
    SPRINTER_906("Mercedes-Benz Sprinter · W906","Только 318 CDI 3.0 184 л.с. (2006, 2008), 515 CDI 150 л.с. (2007) 316 CDI 2.1 160 л.с. по таблице (2010) или 518 CDI OM 642 135 кВт (2009). Исключена старая колодка на 14 контактов.","11-500"),
    TRANSIT("Ford Transit · TDCi","Дизель 2.2 TDCi 85 л.с. (2007–2008), 130 (2007), 115 (2008), 140 (2009, 2012) или 2.4 TDCi 140 (2007–2008). Исключён Transit Connect.","11-500"),
    EU_HD_AUTO("Двигатель · HD-OBD","Только HD-OBD X200 на 16 контактов. Автоматическое определение OBD CAN."),
    EU_HD_250("Евро-4/5 · диагностика двигателя","Только штатная 16-контактная колодка из профиля машины. Проверка OBD CAN на 250 кбит/с.",requiredKbps=250),
    US_DIESEL("Пикап США · OBD II","Только американское грузовое исполнение с подтверждённым OBD II на 6/14.","11-500"),
    // 13 CCR 1968.2(g)(4.4.1). Use after the California PDTC phase-in, only
    // on the listed light trucks, and only after both prior lists are valid.
    CA_PERMANENT("США · постоянные ошибки","Только указанные грузовые исполнения с сертификацией California OBD II с 2012 года.",requiredKbps=500),
    DIAGRAM_11_500("Двигатель · 11 бит","Только указанное исполнение с ISO 15765-4, 11 бит, 500 кбит/с.","11-500"),
    DIAGRAM_500("Двигатель · OBD II 500","Только подтверждённая схема OBD II, SAE J1979 при 500 кбит/с.",requiredKbps=500),
    DIAGRAM_250("Двигатель · OBD 250","Только подтверждённая схема EOBD 250 кбит/с.",requiredKbps=250),
    YMZ_AUTO("ЯМЗ-530 · Bosch EDC7 / EDC17CV44","ЯМЗ-530 Евро-5 с прямой колодкой диагностики двигателя CAN 6/14."),
    FIELD_AUTO("Двигатель · автоматический поиск",MiniIsuzuField.check),
    ISUZU("Isuzu 4HK1 · B31","Мексика, 4HK1 Euro V по схеме 2020, B31. Схема подтверждает CAN. Отдельно сверьте поддержку OBD по ISO 15765-4."),
    OTHER("Другой грузовик с OBD CAN","Только при явном подтверждении OBD по ISO 15765-4 на этой колодке. Одной пары CAN недостаточно.");

    fun acceptsChannel(channel:String):Boolean =
        channel in setOf("11-250","11-500","29-250","29-500") &&
            (expected==null || expected==channel) &&
            (requiredKbps==null || channel.substringAfter('-')==requiredKbps.toString())

    fun events()=listOf("OBD614_DIRECT_CONFIRMED","OBD614_"+name)
    companion object {
        fun offer(v:MiniSelectedRead):MiniObdVehicle? {
            if(v.system!=null)return null
            MiniObdApplications.find(v)?.let{return it.profile}
            val model=v.model.substringBefore(" · ")
            // Keep the driver's qualified OBD13 entries aligned with the exact generation.
            if(v.model.endsWith(" · OBD13 напрямую") && MiniReadModels.routes(v)==listOf(CdpJ1939Route.CAN_3_11_250)){
                if(v.make=="Volvo" && v.year in 2021..2024 && v.model.contains(" · VECU5 · ") &&
                    model in setOf("VN","VHD","VAH","VNL"))return VOLVO_V5
                if(v.make=="Mack" && v.year in 2021..2024)return when(model){
                    "Anthem"->MACK_AN
                    "Granite"->MACK_GR
                    else->null
                }
            }
            if(v.make=="Mack" && v.year==2021 && MiniDocumentedRoute.offer(v)==MiniDocumentedRoute.MACK5)
                return when(v.model){"Anthem"->MACK_AN;"Granite"->MACK_GR;else->null}
            return when(v.make) {
                "Mercedes-Benz" -> ACTROS.takeIf{v.model in setOf("Actros MP3","Actros 3","Actros") && v.year in 2009..2013}
                "FAW" -> if(v.year!=2023) null else when(v.model){
                    "J7","J7 · LNG CA6SM4-53E61 · J1939 CAN2" -> FAW_J7
                    "J6V","J6V · LNG CA6SM4 · J1939 CAN2" -> FAW_J6V
                    else -> null
                }
                "Volvo" -> if(v.year !in 2013..2021 && !(model in setOf("VN","VNL") && v.year in 2025..2026))null
                    else if(v.model!=model && !v.model.endsWith("VECU4 · OBD13 напрямую"))null
                    else when(model){
                        "VN","VNL","VNM","VNX","VNR" -> VOLVO_VN
                        "VAH" -> VOLVO_VAH
                        "VHD" -> VOLVO_VHD
                        else -> null
                    }
                "Mack" -> if(v.model!=model && !v.model.endsWith("OBD13 напрямую") &&
                    !v.model.endsWith("шасси (16 контактов)")) null else when(model){
                    "MD6" -> MACK_MD6.takeIf{v.year in 2022..2025}
                    "MD7" -> MACK_MD7.takeIf{v.year in 2022..2025}
                    else -> if(v.year !in 2022..2026)null else when(model){
                        "Anthem","AN" -> MACK_AN
                        "Granite","GR" -> MACK_GR
                        "Pinnacle","PI" -> MACK_PI
                        "TerraPro","TE" -> MACK_TE
                        "LR" -> MACK_LR
                        else -> null
                    }
                }
                else -> null
            }
        }
    }
}
private const val MACK_HD="США, дизель Mack MP7 или MP8, VECU5, 16-контактный OBD13. Исключены Cummins и электроисполнения. Отдельно проверьте поддержку OBD для двигателя."
private const val MACK_MD="США, дизель, MD 2022–2025, OBD13. Сверьте поддержку OBD двигателя на этой колодке. Для круглого разъёма этот режим не подходит."

internal object MiniObdCan {
    private val found=Regex("""\*ISO 15765-4 \(CAN (11|29)-(250|500)\)""")
    fun protocol(reply:String):String?=found.matchEntire(reply)?.let{it.groupValues[1]+"-"+it.groupValues[2]}

    // CDP emits one hexadecimal payload with a leading 01 marker in this recording.
    // Reject multiplexed, padded, truncated and out-of-order payloads.
    private fun bytes(reply:String):List<Int>? {
        if(!reply.startsWith("*01 ") || reply.length !in 9..1539)return null
        return reply.drop(1).split(' ').map {
            if(it.length!=2 || it.any{c->c !in "0123456789ABCDEFabcdef"})return null
            it.toInt(16)
        }
    }
    fun codes(reply:String,mode:Int):List<String>? {
        if(mode!=3 && mode!=7 && mode!=10)return null
        val b=bytes(reply) ?: return null
        if(b[1]!=0x40+mode || b.size!=3+2*b[2] || (mode==10 && b[2]==255))return null
        return List(b[2]){index->
            val hi=b[3+2*index]
            val lo=b[4+2*index]
            if(hi==0 && lo==0 || mode==10 && hi==255 && lo==255)return null
            "PCBU"[hi shr 6].toString()+(((hi and 63) shl 8) or lo).toString(16).uppercase().padStart(4,'0')
        }
    }
    private fun summary(code:String,vehicle:MiniObdVehicle):String? {
        val known=when(vehicle) {
            MiniObdVehicle.ISUZU -> MiniCardLookup.obdSummary(code,"Isuzu","4HK1")
            MiniObdVehicle.ACTROS -> MiniCardLookup.obdSummary(code,"Mercedes-Benz")
            else -> MiniCardLookup.obdSummary(code)
        }
        return known ?: when(code){
            "P0650" -> "Цепь контрольной лампы двигателя"
            "U0001" -> "Высокоскоростная шина CAN"
            "P204D" -> "Высокий сигнал датчика давления реагента"
            "P2063" -> "Низкий уровень в цепи управления подачей реагента"
            "P203F" -> "Низкий уровень реагента"
            else -> null
        }
    }
    internal fun descriptions(vehicle:MiniObdVehicle,codes:List<String>):Map<String,String> =
        codes.distinct().mapNotNull{code->summary(code,vehicle)?.let{code to it}}.toMap()

    private fun render(title:String,codes:List<String>,vehicle:MiniObdVehicle):String =
        if(codes.isEmpty())title+" · список пуст" else title+" · "+codes.size+"\n"+
            codes.joinToString("\n"){code->summary(code,vehicle)?.let{code+" — "+it} ?: (code+" — Для этого профиля нет подтверждённой расшифровки")}

    fun run(vehicle:MiniObdVehicle,confirmed:Boolean,ask:(String,Long)->String,
            event:(String)->Unit,progress:(String)->Unit,identify:Boolean=false):MiniBenchResult {
        require(confirmed)
        if(CdpPreparation.run({cmd->ask(cmd,5000L)},ScaniaS6.AdapterIdentity())!="READY")
            return MiniBenchResult(MiniBenchOutcome.FAILED,"Адаптер CDP+ не готов. Опрос не начат.")
        return read(vehicle,ask,event,progress,identify)
    }

    /** After the existing firmware and idle checks. Fixed commands only.
     * 652_9_8 is protocol discovery, not proof of CDP relay positions.
     */
    internal fun read(vehicle:MiniObdVehicle,ask:(String,Long)->String,
                      event:(String)->Unit={},progress:(String)->Unit={},identify:Boolean=false):MiniBenchResult {
        val lines=mutableListOf<String>()
        var stored:List<String>?=null
        var pending:List<String>?=null
        val permanentRead=vehicle==MiniObdVehicle.CA_PERMANENT
        var permanent:List<String>?=null
        var standard:String?=null
        var readingDm1=false
        var active:CdpJ1939Reply?=null
        val identityNotes=mutableListOf<String>()
        fun remember(line:String){
            identityNotes.add(line)
            lines.add(line)
        }
        var idFailure=false
        var closed=false
        var lost=false
        var routeMismatch=false
        var completeFrame=true
        val snapshotEnabled=identify || vehicle==MiniObdVehicle.FIELD_AUTO || vehicle==MiniObdVehicle.ISUZU
        var stage="запуск OBD"
        fun query(command:String,timeout:Long=6000L):String {
            completeFrame=false
            val reply=ask(command,timeout)
            completeFrame=true
            return reply
        }
        fun collect(){
            val yamz=vehicle==MiniObdVehicle.YMZ_AUTO
            progress(if(yamz)"Определяем протокол двигателя ЯМЗ…" else "Проверяем OBD по CAN…")
            if(query("*650")!="*1"){routeMismatch=true;lines.add("Адаптер не подтвердил запуск OBD.");return}
            stage="поиск протокола"
            val response=query("*652_9_8",20000L)
            // Only the listed dual-protocol editions may use this result. A negative,
            // partial or different protocol response cannot start either fault read.
            if(yamz && response=="*SAE J1939-21"){
                readingDm1=true
                stage="активные ошибки J1939"
                event("OBD614_YMZ_J1939")
                progress("Найден J1939. Читаем активные ошибки…")
                val cmd=CdpJ1939Envelope.request(CdpEmissionRead.DM1)
                val raw=query(cmd,CdpJ1939Eobd.WAIT_MS)
                active=if(raw.startsWith("*"))CdpJ1939Envelope.parseLogical(
                    CdpJ1939WireNumbers.forCommand(cmd,raw.drop(1))) else CdpJ1939Reply.Invalid
                return
            }
            if(yamz && protocol(response)==null){
                routeMismatch=response!="*FF"
                event("OBD614_YMZ_UNKNOWN")
                lines.add("Autocom не определил J1939 или OBD двигателя. Запросы ошибок не отправлялись.")
                return
            }
            val channel=protocol(response)
            if(channel==null){
                routeMismatch=response!="*FF"
                event("OBD614_ISO_NOT_FOUND")
                lines.add("Адаптер не подтвердил ISO 15765-4. Коды не запрашивались.")
                return
            }
            lines.add("ISO 15765-4 · "+channel.substringBefore('-')+" бит · "+channel.substringAfter('-')+" кбит/с")
            event("OBD614_CAN_"+channel.replace('-','_'))
            if(!vehicle.acceptsChannel(channel)){
                routeMismatch=true
                event("OBD614_CHANNEL_MISMATCH")
                lines.add("Параметры отличаются от схемы выбранного двигателя. Чтение остановлено.")
                return
            }
            stage="проверка ответа ЭБУ"
            val supported=bytes(query("*608 02 01 00"))
            if(supported==null || supported.size!=7 || supported[1]!=0x41 || supported[2]!=0 ||
                supported.drop(3).all{it==0}){
                if(snapshotEnabled)event("FIELD_OBD_PID00_INVALID")
                lines.add("Нет подтверждения стандартного OBD от ЭБУ. Списки не запрашивались.")
                return
            }
            event("OBD614_PID00_OK")
            standard=channel
            val validMask=supported.drop(3).any{it!=255}
            if(snapshotEnabled && validMask){
                val pids=(1..32).filter{MiniIsuzuField.supports(supported,it)}
                lines.add("Двигатель ответил по OBD. В первой группе поддержано параметров · "+pids.size)
                event("FIELD_OBD_PID_MASK_"+supported.drop(3).joinToString(""){it.toString(16).padStart(2,'0').uppercase()})
            }
            stage="сохранённые ошибки"
            val first=codes(query("*608 01 03"),3)
            if(first==null){lines.add("Ответ на запрос сохранённых кодов не распознан.");return}
            stored=first
            lines.add(render("Сохранённые",first,vehicle))
            progress(lines.joinToString("\n")+"\nЧитаем ожидающие коды…")
            event("OBD614_STORED_"+first.size)
            if(vehicle==MiniObdVehicle.FIELD_AUTO)MiniVisitBlocks.record(3,first,event)
            stage="ожидающие ошибки"
            val second=codes(query("*608 01 07"),7)
            if(second==null){lines.add("Список ожидающих кодов не получен.");return}
            pending=second
            lines.add(render("Ожидающие",second,vehicle))
            event("OBD614_PENDING_"+second.size)
            if(vehicle==MiniObdVehicle.FIELD_AUTO)MiniVisitBlocks.record(7,second,event)
            if(permanentRead){
                if(!validMask || listOf(first,second).any{it.size==255 || "U3FFF" in it || it.size!=it.distinct().size}){
                    event("OBD614_PERMANENT_INCOMPLETE")
                    lines.add("Проверка постоянных ошибок пропущена. Сверьте ответы двигателя.")
                    return
                }
                stage="постоянные ошибки"
                val result=codes(query("*608 01 0A"),10)
                if(result==null || result.distinct().size!=result.size){
                    event("OBD614_PERMANENT_INCOMPLETE")
                    lines.add("Постоянные ошибки не проверены. Ответ 4A не подтверждён.")
                    return
                }
                permanent=result
                lines.add(render("Постоянные",result,vehicle))
                event("OBD614_PERMANENT_"+result.size)
            }
            if(snapshotEnabled && validMask){
                progress(lines.joinToString("\n"))
                MiniIsuzuField.snapshot(supported,first.size,{cmd->
                    stage=if(cmd.endsWith("01 01"))"статус CHECK" else "обороты двигателя"
                    bytes(query(cmd)).also{answer->
                        val valid=if(cmd.endsWith("01 01"))MiniIsuzuField.monitor(answer)!=null
                            else MiniIsuzuField.rpm(answer)!=null
                        if(!valid)idFailure=true
                    }
                },event,::remember)
            }
            // Actros frames 9524/9560. Do not infer the standard from the connector.
            if(identify && !idFailure && validMask && MiniIsuzuField.supports(supported,0x1C)){
                stage="стандарт OBD"
                val info=MiniObdIdentity.complianceReply(bytes(query("*608 02 01 1C")))
                if(info==null){
                    event("OBD614_STANDARD_INVALID")
                    lines.add("Стандарт OBD не получен. Дополнительный опрос остановлен.")
                    return
                }
                remember(info)
                event("OBD614_STANDARD_RECEIVED")
            }
            // Same slot, after both DTC replies, using the observed 09 00 / 09 02 pair only.
            if(identify && !idFailure){
                stage="поддержка идентификации"
                progress(lines.joinToString("\n")+"\nПроверяем идентификацию…")
                val mask=bytes(query("*608 02 09 00"))
                if(!MiniObdIdentity.advertised(mask)){
                    event("OBD614_VIN_NOT_CONFIRMED")
                    return
                }
                stage="идентификация автомобиля"
                val wmi=MiniObdIdentity.manufacturer(bytes(query(MiniObdIdentity.request)))
                if(wmi!=null){
                    event("OBD614_VIN_FORMAT_OK")
                    remember("VIN получен · код изготовителя "+wmi)
                }else event("OBD614_VIN_INVALID")
            }
        }
        try {
            collect()
        }catch(e:Exception){
            if(e is InterruptedException)Thread.currentThread().interrupt()
            lost=true
            if(snapshotEnabled)lines.add("Не завершён этап «"+stage+"».")
            lines.add("Обмен прерван. Сохранены только полученные ответы.")
        }finally{
            // A late reply must never be treated as confirmation of close.
            if(completeFrame && !lost)try {
                closed=query("*607")=="*1" && KnorrRead.idle{cmd->query(cmd)}
            }catch(e:Exception){if(e is InterruptedException)Thread.currentThread().interrupt()}
        }
        if(!closed)lines.add("Завершение сеанса не подтверждено. Проверьте адаптер перед повтором.")
        if(readingDm1){
            val reply=active as? CdpJ1939Reply.Data
            val issue=reply?.let(CdpFieldDiagnostic::dm1Issue)
            val rows=CdpJ1939Eobd.observations(miniScanRows(CdpJ1939Route.CAN_6_14_250,
                reply,null,false,closed && !lost && issue==null))
            val outcome=when{
                lost || !closed -> MiniBenchOutcome.FAILED
                active==CdpJ1939Reply.NoData -> MiniBenchOutcome.SPP_NO_ECU_DATA
                issue!=null || rows.isEmpty() -> MiniBenchOutcome.FAILED
                else -> MiniBenchOutcome.SPP_CONNECTED
            }
            lines.add(when{
                active==CdpJ1939Reply.AdapterError -> "Autocom отклонил запрос активных ошибок."
                active==CdpJ1939Reply.Invalid -> "Ответ на запрос J1939 не распознан."
                rows.isEmpty() -> "J1939 · список активных ошибок не получен."
                issue!=null -> "J1939 · неполный ответ. "+issue
                else -> "J1939 · ответили блоки — "+rows.size+". Запрошены только активные ошибки."
            })
            event("OBD614_YMZ_DM1_"+if(rows.isEmpty() || issue!=null || !closed)"INCOMPLETE" else "OK")
            return MiniBenchResult(outcome,lines.joinToString("\n"),transportIssue=!closed,blocks=rows)
        }
        if(stored==null)lines.add("Ошибки не прочитаны.")
        else if(pending==null || !closed || permanentRead && permanent==null)lines.add("Результат неполный.")
        val outcome=when{
            !closed || lost || (identify && routeMismatch) -> MiniBenchOutcome.FAILED
            stored==null -> MiniBenchOutcome.SPP_NO_ECU_DATA
            else -> MiniBenchOutcome.SPP_CONNECTED
        }
        val rows=standard?.let{format->
            val info="ISO 15765-4 · "+format.substringBefore('-')+" бит · "+
                format.substringAfter('-')+" кбит/с"+
                identityNotes.joinToString(""){"\n"+it}
            val full=closed && !lost && stored!=null && pending!=null && (!permanentRead || permanent!=null)
            val records=stored.orEmpty().map{it+"\nСохранённая"}+
                pending.orEmpty().map{it+"\nОжидает подтверждения"}+
                permanent.orEmpty().map{it+"\nПостоянная"}
            val row=MiniScanBlock("OBD_ENGINE","Двигатель и выбросы · OBD",records,full,
                responded=true,ecuIdentity=info,
                obdDescriptions=descriptions(vehicle,stored.orEmpty()+pending.orEmpty()+permanent.orEmpty()),
                readNote=if(full)null else if(permanentRead && pending!=null && permanent==null)
                    "Постоянные ошибки не проверены. Ранее полученные коды сохранены."
                else "Опрос не завершён. Показаны только полученные коды.")
            listOf(MiniFaultOrigins.obd(row,format,stored.orEmpty().size,permanent.orEmpty().size))
        }.orEmpty()
        return MiniBenchResult(outcome,lines.joinToString("\n"),transportIssue=!closed,blocks=rows)
    }
}
