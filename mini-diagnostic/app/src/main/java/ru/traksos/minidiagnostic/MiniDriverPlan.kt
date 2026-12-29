package ru.traksos.minidiagnostic

/** A displayed series is never a transport key. Resolve only exact, existing profiles. */
internal sealed class MiniDriverStep(val title:String){
    object Scania:MiniDriverStep("Электронные блоки")
    data class Address(val profile:AddressedFaultProfile):MiniDriverStep(
        profile.screenName) {
        fun operation()=Mp3Operation.Faults(profile,precheck=true,checkOnly=!profile.canReadList,
            verifyRefusalIdle=profile.canReadList)
    }
    data class Engine(val profile:MiniObdVehicle):MiniDriverStep("Двигатель и выбросы")
    data class Network(val route:CdpJ1939Route,val scope:String):MiniDriverStep("Общий опрос блоков")
    data class Field(val profile:CdpBtBenchProfile):MiniDriverStep(
        if(profile==CdpBtBenchProfile.SCANIA_S_ENGINE_18)"Двигатель"
        else if(profile==CdpBtBenchProfile.SCANIA_S_COORDINATOR)"Координатор"
        else if(profile==CdpBtBenchProfile.VOLVO_FH4_EBS)"Тормоза · проверка связи"
        else "Двигатель · проверка связи")
    data class Trailer(val wabco:Boolean):MiniDriverStep(if(wabco)"WABCO TEBS E · проверка связи" else "Knorr TEBS · чтение ошибок")
}

internal data class MiniDriverPlan private constructor(val truck:MiniSelectedRead?,
    val primary:List<MiniDriverStep>,val extra:List<MiniDriverStep>,
    val requirement:String,val additionalCheck:String,val fieldKind:MiniFieldKind?=null){
    val selectedLine get()=(primary.singleOrNull() as? MiniDriverStep.Network)?.takeIf{
        it.scope=="YMZ530_DLC" || it.scope=="ENGINE_CANDIDATE"
    }?.route
    val modelLabel get()=if(selectedLine!=null)truck?.model.orEmpty()+" · "+selectedLine?.label else when(truck?.let{MiniIsuzuField.fieldProfile(it)}){
        CdpBtBenchProfile.ISUZU_F_ENGINE -> "Forward · 4HK1"
        CdpBtBenchProfile.ISUZU_N_ENGINE -> "ELF · 4HK1TS"
        else -> if(truck?.let{MiniAdditionalJ1939.isuzu(it)}==true && primary.singleOrNull() is MiniDriverStep.Network)
            MiniFieldNetwork.ISUZU_PSI_2021.equipment else truck?.model.orEmpty().replace(" · J1939 CAN2","")
        .replace(" · штатный OBD J1939 напрямую"," · штатный разъём")
        .replace(" · OBD13 напрямую"," · штатный 16-контактный разъём")
    }
    val title get()=truck?.let { it.make+" · "+modelLabel+" · "+it.year }
        ?: if(isFNetwork) MiniFieldKind.FORWARD.title+" · "+MiniFieldNetwork.ISUZU_F_B67.equipment
            else fieldKind?.title ?: primary.first().title
    val isFNetwork get()=truck==null && fieldKind==MiniFieldKind.FORWARD && primary.singleOrNull()==MiniFieldNetwork.fStep
    fun steps(confirmed:Boolean)=if(confirmed)primary+extra else primary
    fun current():Boolean = when {
        truck!=null -> options(truck).contains(this)
        isFNetwork -> isuzuFNetwork()==this
        fieldKind!=null -> field(fieldKind)==this
        else -> (primary.singleOrNull() as? MiniDriverStep.Trailer)?.let{trailer(it.wabco)==this}==true
    }
    companion object {
        fun isuzuFNetwork()=MiniDriverPlan(null,listOf(MiniFieldNetwork.fStep),emptyList(),
            MiniFieldNetwork.fOffer.note,"",MiniFieldKind.FORWARD)
        fun field(model:MiniFieldKind)=MiniDriverPlan(null,listOf(MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO)),
            emptyList(),MiniIsuzuField.check,"",model)
        fun trailer(wabco:Boolean)=MiniDriverPlan(null,listOf(MiniDriverStep.Trailer(wabco)),emptyList(),
            "Убедитесь, что установлен "+(if(wabco)"WABCO TEBS E. Проверяем только связь с блоком." else "Knorr TEBS.")+
                " Нужен совместимый адаптер ISO 7638 для ISO 11992.","")
        fun forTruck(selection:MiniSelectedRead):MiniDriverPlan? {
            if(selection.system!=null)return null
            val v=selection.withActrosScan()
            val primary=mutableListOf<MiniDriverStep>()
            val extra=mutableListOf<MiniDriverStep>()
            val checks=mutableListOf<String>()
            var additional=""
            val scania=MiniScaniaRead.supported(v)
            if(scania)primary.add(MiniDriverStep.Scania)
            // Keep identification-only checks after list readers. Each has its own close.
            v.addressedProfiles().sortedByDescending{it.canReadList}.forEach{primary.add(MiniDriverStep.Address(it))}
            if(primary.isEmpty()){
                val fields=MiniConnectionCatalog.choices(v)
                for(p in fields)primary.add(MiniDriverStep.Field(p))
                if(fields.isNotEmpty()){
                    checks.add(when(v.make){
                        "Scania"->"Только S 2018 с двигателем DC16. Чтение пробное."
                        "Volvo"->"Только FH4 2019 с D13K или D16K. Проверяем связь, список ошибок пока недоступен."
                        "Isuzu"->"Проверьте двигатель "+(if(v.year==2016)"4HK1" else "4HK1TS")+". После чтения общих ошибок отдельно проверим фирменную связь с двигателем."
                        else->"Проверьте исполнение по заводской документации."
                    })
                }
            }
            val isuzu=MiniIsuzuField.fieldProfile(v)
            if(isuzu!=null && primary.singleOrNull()==MiniDriverStep.Field(isuzu)){
                // Keep one confirmation for this exact vehicle and compatible direct cable.
                // Read the actual lists before the separate, recorded link test.
                primary.add(0,MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO))
                checks.add(MiniIsuzuField.check+" Для обеих проверок нужен один совместимый кабель.")
            }
            val obd=MiniObdVehicle.offer(v)
            if(obd!=null){
                val fit=MiniObdApplications.find(v)
                val check=if(fit==null)obd.check+" Прямой 16-контактный кабель, стандартный OBD CAN на 6/14. Адаптер выполнит автопоиск."
                    else fit.equipment+" Пробное чтение общих ошибок двигателя. По схеме машины подтвердите OBD на контактах 6/14 и прямой 16-контактный кабель. Адаптер проверит протокол сам."
                if(primary.isEmpty()){
                    primary.add(MiniDriverStep.Engine(obd))
                    checks.add(check)
                }else{
                    extra.add(MiniDriverStep.Engine(obd))
                    additional=check
                }
            }
            // Use an unambiguous documented line only. A bus with several possible
            // rates, an unknown cable or alternative wiring requires a master.
            val offer=MiniSelectedSae.offer(v)
            val one=offer?.routes?.singleOrNull()
            if(offer!=null && offer.scope!="SCANIA_PGR" && one!=null && offer.allows(listOf(one),true,true) &&
                MiniAutoRead.networkPlan(v,listOf(one),null) is MiniAutoRead.Network){
                val step=MiniDriverStep.Network(one,offer.scope)
                val note=offer.note+" Подключение · "+one.label+". После ответа опросим идентификаторы блоков в этой сети."
                if(primary.isEmpty()){
                    primary.add(step)
                    checks.add(note)
                }else if(extra.isEmpty() && !scania && obd!=null &&
                    (MiniNinePinRead.fawLabel(v.make,v.model) || (one.pins=="3/11" && v.model.endsWith("OBD13 напрямую")))){
                    // Same direct connector, independent documented network. No harness change.
                    extra.add(step)
                    additional=note
                }
            }
            if(primary.isEmpty())return null
            if(v.make=="Mercedes-Benz" && primary.any{it is MiniDriverStep.Address})
                checks.add("Только Actros MP3 со штатным диагностическим разъёмом. После опознавания запросим ошибки на 14 адресах. Ещё два адреса проверим только на связь. Некоторые блоки могут отсутствовать.")
            if(scania)checks.add("Проверьте штатный диагностический разъём и подходящий кабель Scania.")
            return MiniDriverPlan(v,primary,extra,checks.joinToString("\n"),additional)
        }
        fun canContinue(result:MiniBenchResult)=!result.transportIssue && !result.journalIssue &&
            (result.outcome==MiniBenchOutcome.SPP_CONNECTED ||
                result.outcome==MiniBenchOutcome.SPP_NO_ECU_DATA ||
                (result.outcome==MiniBenchOutcome.FAILED && result.addressedCleanRefusal))

        // No guessed speed and no second attempt. Only the exact documented
        // engine candidates can be split into mutually exclusive line choices.
        private fun options(v:MiniSelectedRead):List<MiniDriverPlan>{
            forTruck(v)?.let{return listOf(it)}
            if(v.system!=null)return emptyList()
            val engine=MiniEngineNetwork.find(v)
            val scope=when {
                engine!=null && !engine.typeOne -> "YMZ530_DLC"
                MiniAdditionalJ1939.requiresConfirmedDirect(v) -> "ENGINE_CANDIDATE"
                else -> return emptyList()
            }
            val offer=MiniSelectedSae.offer(v) ?: return emptyList()
            val pair=listOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500)
            if(offer.scope!=scope || offer.routes!=pair)return emptyList()
            return pair.mapNotNull{line->
                val single=listOf(line)
                if(!offer.allows(single,true,true) ||
                    MiniAutoRead.networkPlan(v,single,null) !is MiniAutoRead.Network)return@mapNotNull null
                val check=offer.note+" Выбрано · "+line.label+
                    ". Если скорость неизвестна, отмените чтение. Опрос только этой сети, без переключения скорости."
                MiniDriverPlan(v,listOf(MiniDriverStep.Network(line,scope)),emptyList(),check,"")
            }
        }

        fun candidates(make:TruckCandidate,series:MiniVehicleSeries,year:Int):List<MiniDriverPlan>{
            val exact=series.exactModels.filter{it in make.families}.flatMap{m->
                if(year !in MiniObdApplications.years(make.maker,m))emptyList()
                else MiniSelectedRead.truck(VehicleKind.TRUCK,make,m,year,null)?.let{options(it)}.orEmpty()
            }
            // Do not infer a new model from horsepower. For a common route prefer
            // the supported series key, retaining different wiring requirements.
            return exact.distinctBy{listOf(it.primary,it.extra,it.requirement,it.additionalCheck)}
        }
    }
}

internal object MiniMasterAccess {
    fun permits(master:Boolean,active:Boolean,sameAccount:Boolean,now:Long,expires:Long)=
        master && active && sameAccount && now>0 && expires>now
}
