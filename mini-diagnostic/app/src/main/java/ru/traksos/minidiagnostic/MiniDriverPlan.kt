package ru.traksos.minidiagnostic

/** A displayed series is never a transport key. Resolve only exact, existing profiles. */
internal sealed class MiniDriverStep(val title:String){
    object Scania:MiniDriverStep("Электронные блоки")
    data class Address(val profile:AddressedFaultProfile):MiniDriverStep(profile.screenName)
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
    val requirement:String,val additionalCheck:String){
    val modelLabel get()=truck?.model.orEmpty().replace(" · J1939 CAN2","")
        .replace(" · штатный OBD J1939 напрямую"," · штатный разъём")
        .replace(" · OBD13 напрямую"," · штатный 16-контактный разъём")
    val isuzuWithoutYear get()=truck==null && primary.singleOrNull()==MiniDriverStep.Engine(MiniObdVehicle.ISUZU_AUTO)
    val title get()=truck?.let { it.make+" · "+modelLabel+" · "+it.year }
        ?: if(isuzuWithoutYear)MiniIsuzuField.title else primary.first().title
    fun steps(confirmed:Boolean)=when {
        !confirmed -> primary
        // When both were explicitly confirmed, preserve actual DTC data even
        // if the subsequent, separate OEM link check gets no response.
        truck?.make=="Isuzu" && extra.singleOrNull()==MiniDriverStep.Engine(MiniObdVehicle.ISUZU_AUTO) -> extra+primary
        else -> primary+extra
    }
    fun current():Boolean = when {
        truck!=null -> forTruck(truck)==this
        isuzuWithoutYear -> isuzu()==this
        else -> (primary.singleOrNull() as? MiniDriverStep.Trailer)?.let{trailer(it.wabco)==this}==true
    }
    companion object {
        fun isuzu()=MiniDriverPlan(null,listOf(MiniDriverStep.Engine(MiniObdVehicle.ISUZU_AUTO)),
            emptyList(),MiniIsuzuField.check,"")
        fun trailer(wabco:Boolean)=MiniDriverPlan(null,listOf(MiniDriverStep.Trailer(wabco)),emptyList(),
            "Убедитесь, что установлен "+(if(wabco)"WABCO TEBS E. Проверяем только связь с блоком." else "Knorr TEBS.")+
                " Нужен совместимый адаптер ISO 7638 для ISO 11992.","")
        fun forTruck(v:MiniSelectedRead):MiniDriverPlan? {
            if(v.system!=null)return null
            val primary=mutableListOf<MiniDriverStep>()
            val extra=mutableListOf<MiniDriverStep>()
            val checks=mutableListOf<String>()
            var additional=""
            val scania=MiniScaniaRead.supported(v)
            if(scania)primary.add(MiniDriverStep.Scania)
            v.addressedProfiles().filter{it.canReadList}.forEach{primary.add(MiniDriverStep.Address(it))}
            if(primary.isEmpty()){
                val fields=MiniConnectionCatalog.choices(v)
                for(p in fields)primary.add(MiniDriverStep.Field(p))
                if(fields.isNotEmpty()){
                    checks.add(when(v.make){
                        "Scania"->"Только S 2018 с двигателем DC16. Чтение пробное."
                        "Volvo"->"Только FH4 2019 с D13K или D16K. Проверяем связь, список ошибок пока недоступен."
                        "Isuzu"->"Проверьте двигатель "+(if(v.year==2016)"4HK1" else "4HK1TS")+". Фирменный опрос проверит только связь с двигателем."
                        else->"Проверьте исполнение по заводской документации."
                    })
                }
            }
            val isuzu=MiniIsuzuField.fieldProfile(v)
            val obd=if(isuzu!=null && primary.singleOrNull()==MiniDriverStep.Field(isuzu))
                MiniObdVehicle.ISUZU_AUTO else MiniObdVehicle.offer(v)
            if(obd!=null){
                val fit=MiniObdApplications.find(v)
                val check=if(obd==MiniObdVehicle.ISUZU_AUTO)MiniIsuzuField.check+" Подтвердите обе проверки на одном кабеле."
                    else if(fit==null)obd.check+" Прямой 16-контактный кабель, стандартный OBD CAN на 6/14. Адаптер выполнит автопоиск."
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
            if(offer!=null && offer.scope!="SCANIA_PGR" && one!=null && offer.allows(listOf(one),true,false) &&
                MiniAutoRead.networkPlan(v,listOf(one),null) is MiniAutoRead.Network){
                val step=MiniDriverStep.Network(one,offer.scope)
                val note=offer.note+" Подключение: "+one.label+"."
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
                checks.add("Только Actros MP3 со штатным диагностическим разъёмом.")
            if(scania)checks.add("Проверьте штатный диагностический разъём и подходящий кабель Scania.")
            return MiniDriverPlan(v,primary,extra,checks.joinToString("\n"),additional)
        }
        fun canContinue(result:MiniBenchResult)=!result.transportIssue && !result.journalIssue &&
            (result.outcome==MiniBenchOutcome.SPP_CONNECTED ||
                result.outcome==MiniBenchOutcome.SPP_NO_ECU_DATA ||
                (result.outcome==MiniBenchOutcome.FAILED && result.addressedCleanRefusal))

        fun candidates(make:TruckCandidate,series:MiniVehicleSeries,year:Int):List<MiniDriverPlan>{
            val exact=series.exactModels.filter{it in make.families}.mapNotNull{m->
                if(year !in MiniObdApplications.years(make.maker,m))null
                else MiniSelectedRead.truck(VehicleKind.TRUCK,make,m,year,null)?.let{forTruck(it)}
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
