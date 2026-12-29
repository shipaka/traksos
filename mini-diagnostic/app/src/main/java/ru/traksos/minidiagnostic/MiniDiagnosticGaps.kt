package ru.traksos.minidiagnostic

/** Read-only projection of the current build. Neither a reference nor a
 * successful previous visit grants access to the adapter. */
internal object MiniDiagnosticGaps {
    data class Key(val make:String,val model:String) {
        val title get()="$make · $model"
        val guide by lazy { MiniChassisDocuments.forMake(make) }
        val service by lazy { MiniServiceEvidence.row(make,model) }
        val refs by lazy { MiniDiagnosticSources.entries(make,model) }
        val terms by lazy {
            listOf(make,model,miniMakeTerms(make),service?.equipment.orEmpty()).plus(refs.flatMap{listOf(it.scope,it.fact)})
                .joinToString(" ").lowercase()
        }
        val years by lazy { MiniVehicleSeriesCatalog.validYears(make,model,MiniReadModels.years(make,model)) }
    }
    val trucks by lazy {
        MiniTruckPicker.candidates.flatMap{m->m.families.map{Key(m.maker,it)}}
    }
    val trailers by lazy { MiniDiagnosticSources.trailers.map{Key(it.first,it.second)} }
    private val menu by lazy { trucks.associateBy { it.make to it.model } }
    fun search(query:String,sourcesOnly:Boolean):List<Key> {
        val words=query.trim().lowercase().split(Regex("\\s+")).filter{it.isNotBlank()}
        return (trailers+trucks).filter { k ->
            (!sourcesOnly || k.guide!=null || k.service!=null || k.refs.isNotEmpty()) && words.all{it in k.terms}
        }
    }
    enum class Step(val title:String,val detail:String) {
        FIELD("Частичное чтение в журнале","Сравните ответ каждого адреса с текущим сеансом. Проверьте комплектацию и версию ЭБУ для адресов без данных."),
        LIST("Есть фирменный запрос ошибок","Проверьте точную модификацию и кабель. Нужен ответ каждого ЭБУ с полным списком и штатным завершением."),
        TRIAL("Есть пробный профиль","Уточните вариант блока и кабель. Для подтверждения нужен полный ответ со списком ошибок."),
        LINK("Фирменная проверка связи","Для чтения нужны проверенные запрос списка ошибок и формат полного ответа именно этой версии ЭБУ."),
        MANUAL("Чтение после сверки схемы","Выберите в меню SAE J1939 точное исполнение и год. Сверьте двигатель, диагностический протокол и выход кабеля. Если есть только ISO 27145, запускать J1939 нельзя."),
        BUS("Есть вариант SAE J1939","Сверьте назначение сети, скорость и кабель. Для каждого адреса нужен полный DM1. Результат DM2 учитывается отдельно."),
        PORT("Есть сведения о подключении","Сверьте разъём по схеме шасси. Нужны привязка адаптера к линии, идентификация ЭБУ и обмен чтения ошибок."),
        ECU("Есть варианты блоков","Сверьте номер блока, ПО и тип связи. Найдите схему диагностического разъёма для этого исполнения."),
        UNKNOWN("Профиль чтения не найден","Уточните шасси и рынок, двигатель и номер ЭБУ. Нужна схема от диагностической колодки до блока или шлюза.")
    }
    data class Summary(val step:Step,val blocks:List<String>,val network:String?,
        val field:String?,val refs:List<MiniDiagnosticSources.Ref>,val chassis:String,
        val civil:List<MiniJ1939CivilReference.Evidence>)
    fun fieldSummary(samples:List<MiniChannelEvidence.Sample>):String {
        val complete=samples.mapNotNull{it.records}
        return "Mini v11 · Scania G 2011 · один выезд. Адресов: "+samples.size+
            ", списков: "+complete.size+", из них пустых: "+complete.count{it==0}+
            ", кодов: "+complete.sum()+", без ответа ЭБУ: "+(samples.size-complete.size)+"."
    }
    fun inspect(make:String,model:String,year:Int):Summary? {
        val key=menu[make to model] ?: return null
        if(year !in key.years)return null
        val v=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)
            ?: return null
        val plan=MiniConnectionCatalog.plan(v)
        val primary=plan.observed.filter { it.primary }
        val refs=MiniDiagnosticSources.forYear(make,model,year)
        val chassis=miniChassisNotes(make,model,year)
        val civil=MiniJ1939CivilReference.forModel(make,model)
        val field=if(make=="Scania" && model=="G" && year==2011)
            fieldSummary(MiniChannelEvidence.g2011) else null
        val trial=primary.any{it.reader==MiniConnectionCatalog.Reader.SCANIA_TRIAL}
        val listReader=plan.scania || plan.blocks.any{it.canReadList}
        val blocks=buildList {
            if(plan.scania)add("Scania S6 · до "+ScaniaS6.routeCount()+" адресов")
            plan.blocks.forEach { add((if(it.canReadList)"Ошибки · " else "Связь · ")+it.label) }
            for(route in primary){
                val label=if(route.reader==MiniConnectionCatalog.Reader.SCANIA_TRIAL)
                    "Пробное чтение" else "Только связь"
                add(label+" · "+route.system?.title.orEmpty())
                MiniChannelEvidence.note(route.profile).takeIf{it.isNotBlank()}?.let{add(it)}
            }
            plan.observed.mapNotNull{it.restriction}.distinct().forEach{add(it)}
        }
        val network=plan.sae?.let{offer->
            val extra=MiniNinePinRead.secondary(v,false)
            val note=MiniIncompleteProfiles.exact(v)?.note ?: offer.note
            "Варианты на стороне CDP+ · "+offer.routes.joinToString(" / "){it.label}+
                "\n"+note+(if(extra!=null)"\nОтдельный кабель · "+extra.vehicleCheck+" "+extra.cableCheck else "")
        }
        val step=when {
            field!=null -> Step.FIELD
            listReader -> Step.LIST
            trial -> Step.TRIAL
            primary.isNotEmpty() || plan.blocks.isNotEmpty() -> Step.LINK
            plan.sae?.service!=null -> Step.MANUAL
            network!=null -> Step.BUS
            chassis.isNotBlank() || refs.any{it.kind==MiniDiagnosticSources.Kind.WIRING} -> Step.PORT
            refs.any{it.kind==MiniDiagnosticSources.Kind.UNITS} -> Step.ECU
            else -> Step.UNKNOWN
        }
        return Summary(step,blocks,network,field,refs,chassis,civil)
    }
}
