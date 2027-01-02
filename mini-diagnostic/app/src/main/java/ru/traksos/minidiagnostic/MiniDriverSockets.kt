package ru.traksos.minidiagnostic

/**
 * Project a closed set of documented read actions into the ordinary vehicle menu.
 * A selector, consent or year never comes from search text. The master's original
 * plans are retained, including the two explicit rates when available.
 */
internal object MiniDriverSockets {
    enum class Mode { NETWORK, DISCOVERY, ENGINE, LEGACY }
    data class Socket(val mode:Mode,val title:String,val manual:CdpJ1939Route?=null,
        val obdOnly:Boolean=false){
        val workshop get()=manual!=null || obdOnly
    }
    const val SEARCH_SCOPE="DRIVER_DISCOVERY_"
    private val low=CdpJ1939Route.CAN_6_14_250
    private val high=CdpJ1939Route.CAN_6_14_500
    private val qualified=setOf("MAZ_BDI_651","MAZ_BDI_6511","MAZ_XS636_653","YMZ530_DLC","MAZ_DUMP_530","MAZ_536_EDC7","MAZ_EDC7_651","MAZ_EDC7_6511",
        "MAZ_6317X5_M240","MAZ_TRACTOR_53603","MAZ_RIGID_53603","MAZ_65853_M240","MAZ_6585_M240",
        "MAZ_SHORT_6312","MAZ_SHORT_5340","MAZ_53445_EDC17","URAL_53622","URAL_65654_M240",
        "URAL_NEXT_5557","URAL_536_EDC7","URAL_NEXT_72","URAL_NEXT_74","URAL_NEXT_76","GAZ_BUSINESS_ISF","GAZ_53443","GAZ_CITY_53443",
        "KAMAZ_740_MS61","HANVAN_EDC17","AUMARK_C10_ISF","ISF_JAC_38","ISF_33106_38",
        "ISF_DFA_80","ISF_DFA_100N","ISF_DFA_100T","ISF_DFA_120N","ISF_DFA_120T")
    private val fixed=setOf("AVIA_ISB_E4","CT660_1386","ISUZU_H_US","WSTAR_1A22_I","WSTAR_1A22_II",
        "WSTAR_1A23_ENH","MD_VECU5_DL10","PHOENIX_A100","DAF_A100_D358","DAF_A100_D358L",
        "IVECO_ECB_TECTOR","IVECO_ECB_BC2","IVECO_ECB_TRAKKER","STRALIS_ECB2",
        "INTL_0508051_CD","INTL_0508095_CD","INTL_0508096_CD","INTL_0508097_CD",
        "DOC_TYPE1","DOC_TYPE2")
    private const val direct="Нужна штатная 16-контактная колодка диагностики двигателя с CAN на 6/14 и прямой кабель. "+
        "Для круглой колодки, отдельного разъёма тормозов, телематики или K-линии этот вариант не подходит."
    private const val discovery="Autocom сам определит протокол. Только при подтверждении J1939 запросим активные ошибки. "+
        "Скорость вручную выбирать не нужно."
    const val SCANIA_ADAPTER_CHECK="Только специально проверенная круглая колодка Scania 16. Исключить K1 и трапециевидный OBD. На стороне машины по схеме должны быть 1 питание, 2 масса, 5 CAN-H и 9 CAN-L. "+
        "На стандартной OBD контакт 5 — сигнальная масса. Если контакт 5 — масса, питание на 16 или распиновка неизвестна, этот переходник подключать нельзя."
    fun specialScania(p:MiniDriverPlan)=p.truck?.make=="Scania" &&
        (p.socket?.title=="Переходник Scania 16" || p.diagram?.scope=="DOC_R49")
    private const val scania="Только Scania Евро-6 с электросистемой 9742A и специальным переходником Scania 16 для диагностики J1939 "+
        "(5→6 и 9→14). Прямой кабель, C137, BWS, FMS и поколение 9742B не подходят. "+
        "Нужна поддержка диагностики J1939 на этой колодке. Одной маркировки 9742A недостаточно. "+SCANIA_ADAPTER_CHECK
    // These badges require a specific engine check, even in the grouped menu.
    private val separateScania=setOf("450","500","580","460","590","NTG","P320B","L")
    private fun network(p:MiniDriverPlan,all:List<MiniDriverPlan>):MiniDriverPlan? {
        val d=p.diagram ?: return null
        val v=d.vehicle
        if(d.route.pins!="6/14")return null
        if(d.scope in fixed || d.scope.startsWith("TYPE1_")){
            // A bulletin naming OBD16 alone does not establish a Type II lead.
            if(d.scope=="DOC_TYPE2" && v.make=="Western Star")return null
            val label=d.label.substringBeforeLast(" · ")
            return p.copy(socket=Socket(Mode.NETWORK,label),diagram=null,
                requirement=d.check+" Проверьте соответствие кабеля и питания. Опросим активные и сохранённые ошибки.")
        }
        val special=d.scope=="DOC_R49" && v.make=="Scania" &&
            MiniServiceEvidence.find(v)?.family==MiniServiceEvidence.Family.R49
        if(!special && d.scope !in qualified)return null
        if(d.route!=low || all.none{q->q.diagram?.let{
            it.vehicle==v && it.scope==d.scope && it.route==high && it.check==d.check}==true})return null
        // low is the existing EOBD driver's admission slot. No direct init is
        // sent. The adapter does not report a J1939 bit rate.
        val step=MiniDriverStep.Network(low,SEARCH_SCOPE+d.scope)
        val label=if(special)"Переходник Scania 16" else d.label.substringBeforeLast(" · ")
        MiniYamzApplications.equipment(d)?.let { equipment ->
            val check=equipment+" "+direct+" Mini определит протокол. По J1939 читаем активные ошибки, "+
                "по OBD двигателя — сохранённые и ожидающие."
            return p.copy(socket=Socket(Mode.ENGINE,MiniYamzApplications.driverLabel(d)),diagram=null,requirement=check,
                primary=listOf(MiniDriverStep.Engine(MiniObdVehicle.YMZ_AUTO)))
        }
        val equipment=if(special){
            if(v.model in separateScania)requireNotNull(MiniServiceEvidence.find(v)).equipment+" "+scania else scania
        }else {
            // Keep the original restrictions. Only the manual speed selection
            // instruction belongs to a different operation.
            d.check.replace("При другой проводке, неизвестной скорости или только K-линии отмените опрос.",
                "При другой проводке или только K-линии отмените опрос.")
                .replace("прямой кабель и одну скорость.","прямой кабель.")+" "+direct
        }
        return p.copy(socket=Socket(Mode.DISCOVERY,label),diagram=null,primary=listOf(step),
            requirement=equipment+" "+discovery)
    }

    /** The source list is the exact edition before any driver projections. */
    fun project(all:List<MiniDriverPlan>):List<MiniDriverPlan> = all.mapNotNull { p->
        if(p.socket!=null || p.extra.isNotEmpty() || !p.requiresMaster || p.truck?.system!=null)return@mapNotNull null
        val v=p.truck ?: return@mapNotNull null
        when {
            p.engineDiagram!=null && MiniChassisExpansion.workshop(p.engineDiagram) -> null
            p.isVolvo -> p.copy(socket=Socket(Mode.LEGACY,"Кабель Volvo J1708"))
            p.engineDiagram!=null && ((v.make=="Ford" && v.model=="350") ||
                (v.make=="Hyundai" && v.model=="H350") || (v.make=="Chevrolet" && v.model=="Chevy Van")) -> null
            p.engineDiagram!=null -> p.copy(socket=Socket(Mode.ENGINE,p.engineDiagram.label.removePrefix("OBD · ")),
                engineDiagram=null,requirement=p.engineDiagram.equipment+" "+direct+
                " Mini проверит стандартный OBD двигателя до запроса ошибок.")
            else -> network(p,all)
        }?.takeIf{it.truck==v}
    }.distinct()

    private val exact by lazy {
        MiniRouteCatalog.models.flatMap{it.active}.flatMap{it.plans}.filter{it.socket!=null}
            .groupBy{requireNotNull(it.truck)}
    }
    private val additions by lazy {
        exact.values.flatten().groupBy{requireNotNull(it.truck).make}.mapValues{(make,cache)->
            val models=cache.groupBy{requireNotNull(it.truck).model}
            val keys=if(make=="Scania")MiniVehicleSeriesCatalog.groups(make,models.keys.filterNot{it in separateScania})+
                models.keys.filter{it in separateScania}.map{MiniVehicleSeries("exact_"+it,it,listOf(it))}
                else models.keys.map{MiniVehicleSeries(it,it,listOf(it))}
            keys.map{key->
                val items=key.exactModels.flatMap{models.getValue(it)}.groupBy{requireNotNull(it.truck).year}
                val label=when{
                    make=="Scania"->key.title+" · переходник Scania 16"
                    items.values.flatten().all{it.isVolvo}->key.title+" · J1708"
                    else ->key.title
                }
                // A shared Scania selection has no asserted engine badge. Keep
                // the original per-badge records for search and garage lookup.
                val common=make=="Scania" && key.exactModels.size>1
                val grouped=items.mapValues{(year,plans)->
                    val unique=plans.distinctBy(MiniDriverRanges::path)
                    if(!common)unique else unique.map{plan->
                        val series=MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(key.title)),
                            key.title,year,null)
                        plan.copy(truck=requireNotNull(series))
                    }
                }
                DriverFamily(key.copy(id="socket/"+key.id,title=label),grouped,items)
            }
        }
    }
    val index by lazy {
        val result=miniDriverIndex.toMutableMap()
        for((make,groups) in additions){
            val brand=result.keys.firstOrNull{it.maker==make} ?:
                MiniTruckPicker.candidates.firstOrNull{it.maker==make} ?:
                TruckCandidate(make,groups.flatMap{it.group.exactModels}.distinct())
            result[brand]=result[brand].orEmpty()+groups
        }
        result.toMap()
    }
    private val series by lazy {
        additions["Scania"].orEmpty().flatMap{it.plans.values.flatten()}.groupBy{requireNotNull(it.truck)}
    }
    private val spans by lazy {
        additions.values.flatten().flatMap{it.ranges+it.badges.values.flatten()}.flatMap{it.plans}
            .filter{it.truck?.span!=null}.groupBy{requireNotNull(it.truck)}
    }
    private fun roots(v:MiniSelectedRead)=when{
        v.span!=null -> spans[v].orEmpty()
        v.make=="Scania" -> exact[v].orEmpty()+series[v].orEmpty()
        else -> exact[v].orEmpty()
    }

    // Discovery is issued only by network() after BOTH approved 6/14
    // choices passed the exact same vehicle, scope and wiring check.
    private fun fixedRates(base:MiniDriverPlan):List<MiniDriverPlan>{
        val socket=base.socket ?: return emptyList()
        if(socket.workshop)return emptyList()
        val step=base.primary.singleOrNull() ?: return emptyList()
        val yamz=step==MiniDriverStep.Engine(MiniObdVehicle.YMZ_AUTO) && socket.mode==Mode.ENGINE
        val scope=when{
            yamz -> "YMZ530_MOTOR_614"
            socket.mode==Mode.DISCOVERY && step is MiniDriverStep.Network -> step.scope.removePrefix(SEARCH_SCOPE)
            else -> return emptyList()
        }
        val check=if(yamz)base.requirement.substringBefore(" Mini определит протокол") else base.requirement.removeSuffix(discovery)
        val choices=listOf(low,high).map{rate->
            base.copy(socket=socket.copy(mode=Mode.NETWORK,manual=rate),
                requirement=check+" Сверьте сеть J1939 на 6/14, "+rate.kbps+" кбит/с.",
                primary=listOf(MiniDriverStep.Network(rate,scope)))
        }
        if(!yamz)return choices
        // The 01/03/07 branch retains adapter detection. Never force the
        // detected ISO channel to the rate of the independent J1939 path.
        return listOf(base.copy(socket=socket.copy(obdOnly=true),
            requirement=check+" Только диагностика двигателя OBD на 6/14.",
            primary=listOf(MiniDriverStep.Engine(MiniObdVehicle.OTHER))))+choices
    }
    fun rateChoices(p:MiniDriverPlan):List<MiniDriverPlan>{
        if(!p.discoversNetwork && p.socket?.workshop!=true &&
            p.primary.singleOrNull()!=MiniDriverStep.Engine(MiniObdVehicle.YMZ_AUTO))return emptyList()
        val v=p.truck ?: return emptyList()
        for(base in roots(v)){
            val rates=fixedRates(base)
            if(rates.isNotEmpty() && (base==p || p in rates))return listOf(base)+rates
        }
        return emptyList()
    }
    fun legacyGroup(p:MiniDriverPlan):MiniDriverPlan?{
        if(p.socket?.mode!=Mode.LEGACY || p.block==null)return null
        return roots(p.truck ?: return null).firstOrNull{it.socket==p.socket && it.onlyBlock(p.block)==p}
    }
    fun valid(p:MiniDriverPlan):Boolean {
        val v=p.truck ?: return false
        if(p.socket?.workshop==true)return p in rateChoices(p)
        if(p.block!=null)return legacyGroup(p)!=null
        return p in roots(v)
    }
    fun events(p:MiniDriverPlan,step:MiniDriverStep.Network):List<String>{
        require(p.current() && p.primary.singleOrNull()==step)
        val v=requireNotNull(p.truck)
        val tags=when(p.socket?.mode) {
            Mode.DISCOVERY -> listOf("DRIVER_EOBD_614","DRIVER_"+step.scope.removePrefix(SEARCH_SCOPE))
            Mode.NETWORK -> listOf("DRIVER_NETWORK_"+step.scope,"SELECTED_SAE_LINE_"+step.route.name)
            else -> error("Unknown network profile")
        }
        return v.journalEvents()+tags
    }
}
