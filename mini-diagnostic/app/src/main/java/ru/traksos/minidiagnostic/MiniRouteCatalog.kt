package ru.traksos.minidiagnostic

/** Read actions come only from the typed drivers. Text search, aliases,
 * connector documents, similar years and ECU identifiers cannot start a scan. */
internal object MiniRouteCatalog {
    data class Edition(val year:Int,val plans:List<MiniDriverPlan>,val volvo:MiniSelectedRead?) {
        val available get()=plans.isNotEmpty() || volvo!=null
        val automatic get()=plans.any{!it.requiresMaster}
    }
    class Model(val pick:MiniTruckPick,val editions:List<Edition>) {
        val make get()=pick.make
        val model get()=pick.model
        val gm=MiniGmReference.rows.filter{it.pick==pick}
        val motors=MiniEngineLookup.forModel(make,model)
        val active=editions.filter{it.available}
        val automatic=active.any{it.automatic}
        val status=when {
            automatic -> "Автопоиск"
            active.isNotEmpty() -> "Мастер · по схеме"
            else -> "Справка · нет полного маршрута"
        }
        fun matches(words:List<String>)=words.all{token->pick.matches(token) ||
            motors.any{it.engine.contains(token,true)}}
        fun selection(year:Int):MiniSelectedRead? {
            if(editions.none{it.year==year})return null
            return MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)
        }
        fun reason(year:Int):String {
            if(active.any{it.year==year})return ""
            val other=if(active.isEmpty())"" else "Для других лет есть отдельные варианты. "
            val row=MiniServiceEvidence.row(make,model)
            val lead=MiniServiceNetwork.generation(make,model)
            return other+when {
                make=="Mercedes-Benz" && model=="Actros 3" && year in 2009..2013 ->
                    "Если подтверждено исполнение MP3, выберите «Actros MP3» и тот же год. Там доступен адресный опрос."
                lead!=null && year !in lead -> "Для отдельной сервисной линии окно подбора ${MiniConnectionYears.label(lead)}. Этот год вне диапазона."
                gm.any{it.year==year} -> "Есть адреса-кандидаты GM. Для CAN 12/13 не проверены выбор линии реле и обмен CDP+ по Bluetooth."
                make=="Isuzu" && model in setOf("F series","Forward","FSR","FTR","FVR") && year in 1998..2001 ->
                    "Для F с J1708 известен вариант 7+/15−. Нет подтверждённой распайки переходника CDP+ и привязки запроса MID 128, PID 194. У DLC20 другой интерфейс."
                row!=null && year !in row.years -> "Документ относится к ${MiniConnectionYears.label(row.years)}. Нет подтверждённого варианта на этот год."
                MiniVolvoRead.offered(make,model,null) -> "Для этого года нет привязки фирменных команд Volvo к исполнению блока и колодке."
                make=="Scania" && model in setOf("94","114","124","144","164","4 series","R-94","R-114") ->
                    "Есть данные K1. Нет связки выбора K/L в CDP+, инициализации и запроса ошибок для этого ЭБУ."
                make=="MAN" && model in setOf("F90","F2000","M90","M2000") ->
                    "Для EDC MS5 не установлен полный путь через переходник, старт сеанса и запрос ошибок."
                MiniDiagnosticSources.forYear(make,model,year).isNotEmpty() || miniChassisNotes(make,model,year).isNotBlank() ->
                    "Есть материалы по исполнению. Нет полного совпадения схемы, команды открытия CDP+ и запроса ошибок для выбранного года."
                motors.isNotEmpty() -> "Есть сведения о двигателе. Не определён полный путь от диагностической колодки до запроса к ЭБУ."
                else -> "Для этого исполнения не собрана цепочка от разъёма и линии CDP+ до инициализации и чтения ошибок. Профили соседних моделей не подставляются."
            }
        }
    }

    private fun plans(index:Map<TruckCandidate,List<DriverFamily>>) =
        index.values.asSequence().flatten().flatMap{it.exact.values.asSequence().flatten()}
            .filter{it.truck!=null}

    val models:List<Model> by lazy {
        val published=(plans(miniDriverIndex)+plans(MiniEngineDiagram.index)+sequenceOf(MiniDriverPlan.tk4()))
            .distinct().groupBy{p->requireNotNull(p.truck).let{MiniTruckPick(it.make,it.model)}}
        val makers=MiniTruckPicker.candidates.associateBy{it.maker}
        val gm=MiniGmReference.rows.groupBy{it.pick}
        (MiniTruckPick.picker+published.keys+gm.keys).distinct().sortedWith(compareBy({it.make},{it.model})).map{pick->
            val (make,model)=pick
            val addressPlans=MiniAddressApplications.candidates(make,model)
            val direct=published[pick].orEmpty().groupBy{requireNotNull(it.truck).year}
            val truck=makers[make]
            val service=MiniServiceEvidence.row(make,model)!=null || MiniServiceNetwork.has(make,model)
            val manual=MiniVolvoRead.offered(make,model,null)
            val pgr=make=="Scania" && model in setOf("P","G","R")
            val years=if(pick in gm && model !in truck?.families.orEmpty())gm.getValue(pick).map{it.year}
                else MiniVehicleSeriesCatalog.validYears(make,model,MiniReadModels.years(make,model))
            val editions=(years+direct.keys).distinct().sortedDescending().map { year ->
                val v=if(service || manual || pgr)MiniSelectedRead.truck(VehicleKind.TRUCK,truck,model,year,null) else null
                val old=direct[year].orEmpty()
                val docs=if(v!=null && service && old.none{it.diagram!=null || !it.requiresMaster})
                    MiniVerifiedNetworkChoice.documented(v).map { MiniDriverPlan.byDiagram(it) } else emptyList()
                val volvo=v?.takeIf{manual && MiniVolvoRead.routes(it).isNotEmpty()}
                val sae=if(pgr && v!=null)MiniVerifiedNetworkChoice.separatePgr(v)?.let{MiniDriverPlan.byDiagram(it)} else null
                val choices=old+docs+listOfNotNull(sae,volvo?.let{MiniDriverPlan.volvo(it)})
                val addressed=addressPlans.filter{plan->
                    MiniAddressApplications.matches(requireNotNull(MiniAddressApplications.key(plan)),model,year)
                }
                Edition(year,addressed+MiniDriverSockets.project(choices)+choices,volvo)
            }
            Model(pick,editions)
        }
    }

    fun filter(query:String,onlyReady:Boolean):List<Model> {
        val words=query.trim().split(Regex("\\s+")).filter{it.isNotBlank()}
        return models.filter{(!onlyReady || it.active.isNotEmpty()) && it.matches(words)}
            .sortedBy{if(it.pick.exact(query))0 else if(it.automatic)1 else if(it.active.isNotEmpty())2 else 3}
    }

    fun caption(plan:MiniDriverPlan):String = if(plan.udsGroup!=null || plan.isManK3)plan.title
        else if(plan.discoversNetwork)
        "Поиск Autocom · активные ошибки · "+requireNotNull(plan.socket).title
        else if(plan.isVolvo)"Volvo · опрос J1708 · блоков "+plan.primary.size else plan.diagram?.let{"J1939 · "+it.label}
        ?: plan.engineDiagram?.label ?: plan.primary.joinToString(" + "){step->when(step){
            MiniDriverStep.Scania -> "Scania · 26 адресов"
            is MiniDriverStep.Network -> "J1939 · "+plan.socket?.let{it.title+" · "}.orEmpty()+step.route.label
            is MiniDriverStep.Engine -> if(step.profile==MiniObdVehicle.YMZ_AUTO)"ЯМЗ · поиск OBD или J1939"
                else plan.socket?.let{"OBD · "+it.title} ?: "OBD · двигатель"
            else -> step.title
        }}

    fun explain(plan:MiniDriverPlan):String=buildList {
        add(plan.requirement)
        for(step in plan.steps(true)) {
            if(step in plan.extra)add("Дополнительно по выбору · "+plan.additionalCheck)
            when(step){
                is MiniDriverStep.Network -> if(plan.discoversNetwork){
                    add("CDP+ · поиск на 6/14. Скорость не указана в ответе J1939. Запрашиваем только DM1.")
                }else{
                    add("CDP+ · селектор "+step.route.routeCode+" · "+step.route.label+
                    ". Сетевой запрос. Источник определяется по ответу каждого ЭБУ.")
                    MiniRelayGuide.forPair(step.route.pins,true)?.let{add(it)}
                }
                is MiniDriverStep.Address -> if(!step.profile.canReadList) {
                    val pre=AddressedPrecheck.forProfile(step.profile)
                    add(step.title+" · только связь · "+pre.opening+" → "+pre.query)
                }
                is MiniDriverStep.Field -> if(MiniReadCommands.routes(step).isEmpty()) {
                    val r=MiniConnectionCatalog.route(step.profile)
                    add(step.title+" · "+listOfNotNull(r.adapter.opening,r.diagnostic.next).joinToString(" → "))
                }
                else -> Unit
            }
            for(route in MiniReadCommands.routes(step)) {
                add(route.label+"\n"+route.commands.joinToString(" → "))
                if(route.conditional.isNotEmpty())add("По ответу · "+route.conditional.joinToString(" / "))
            }
        }
    }.filter{it.isNotBlank()}.joinToString("\n\n")
}
