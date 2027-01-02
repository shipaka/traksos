package ru.traksos.minidiagnostic

// Reverse index of primary steps and individually selectable Scania catalogue targets. Search text is never converted into a command or a plan.
internal object MiniReadCommands {
    data class Route(val label:String,val commands:List<String>,val conditional:List<String> = emptyList())
    data class Entry(val plan:MiniDriverPlan,val routes:List<Route>)
    data class Hit(val plan:MiniDriverPlan,val route:Route,val count:Int)

    // Resolve only one unambiguous hit against the original plan. Never parse an
    // ECU address from query text. The reserve S opening belongs to the engine.
    fun singleBlock(hit:Hit):MiniDriverPlan? {
        if(hit.count!=1)return null
        val choice=hit.plan.blocks().singleOrNull{block->
            val address=block.scaniaAddress
            if(address!=null)hit.route.commands.firstOrNull()==ScaniaS6.openingForAddress(address)
            else hit.route in routes(block.step)
        } ?: return null
        return hit.plan.onlyBlock(choice)
    }

    private val scania by lazy {
        ScaniaS6.trucks().map { id ->
            Route("Scania · "+ScaniaS6.candidateTitle(id),listOf(ScaniaS6.openingForAddress(id),
                "*608_1A_80","*608_17_FF_FF"),
                if(id=="30")listOf("*608_1A_8F","*608_1A_8E")
                else if(id=="1E")listOf("Резерв VIS после *255, закрытия и проверки готовности · "+ScaniaS6.VIS_RESERVE)
                else emptyList())
        }
    }
    fun routes(step:MiniDriverStep):List<Route> = when(step){
        MiniDriverStep.IsuzuTk4 -> listOf(Route("ABS TK4-24 · адрес 29",
            listOf(MiniIsuzuTk4.open,MiniIsuzuTk4.setup,MiniIsuzuTk4.command)))
        is MiniDriverStep.Uds -> if(step.target.wwh)
            listOf(Route(step.title,step.target.commands.take(3),listOf("После 62 F8 10 01 · "+
                step.target.commands.drop(3).joinToString(" → "))))
            else listOf(Route(step.title,step.target.commands,
                if(step.target.traxon || step.target.daily!=null)emptyList() else listOf("После 7F 22 31 · "+MiniUdsSession.ALTERNATE)))
        is MiniDriverStep.Man -> listOf(Route(step.title,step.profile.commands))
        MiniDriverStep.Scania -> scania
        is MiniDriverStep.Catalog500 -> {
            val openings=step.profile.openings
            listOf(Route(step.title,listOf(openings.first(),"*608_1A_80","*203","*608_17_FF_FF","*607","*203"),
                openings.drop(1).map{"Резерв после *255 на идентификации и закрытия · "+it}))
        }
        is MiniDriverStep.Volvo -> if(step.key.startsWith("A")){
            if(step in MiniFh4Read.more)listOf(Route(step.title,listOf(Routes15.get(step.key).open,
                "*608_19_02_FF","*607","*203"))) else emptyList()
        }else listOf(Route(step.title,listOf(Routes15.get(step.key).open,
            "*605T215","*605R03","*608_00_F3","*203","*608_00_C2","*607","*203")))
        is MiniDriverStep.Network -> if(step.scope.startsWith(MiniDriverSockets.SEARCH_SCOPE))
            listOf(Route("Поиск протокола CDP+ · 6/14",listOf(CdpJ1939Eobd.VERSION,CdpJ1939Eobd.STATUS,
                CdpJ1939Eobd.PREPARE,CdpJ1939Eobd.SEARCH),
                listOf("Только SAE J1939-21 → "+CdpJ1939Envelope.request(CdpEmissionRead.DM1))))
            else listOf(Route("J1939 · DM1 / DM2 · "+step.scope,
            listOf(step.route.initCommand,CdpJ1939Envelope.request(CdpEmissionRead.DM1),
                CdpJ1939Envelope.request(CdpEmissionRead.DM2))))
        is MiniDriverStep.Engine -> if(step.profile==MiniObdVehicle.YMZ_AUTO)
            listOf(Route("ЯМЗ · поиск протокола на 6/14",listOf("*650","*652_9_8"),
                listOf("SAE J1939-21 → "+CdpJ1939Envelope.request(CdpEmissionRead.DM1),
                    "ISO 15765-4 → *608 02 01 00 → при подтверждении *608 01 03 → *608 01 07")))
            else if(step.profile==MiniObdVehicle.CA_PERMANENT)
                listOf(Route("OBD · двигатель · 03 / 07 / 0A",
                    listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07","*608 01 0A")))
            else listOf(Route("OBD · двигатель · 03 / 07",
            listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07")))
        is MiniDriverStep.Address -> if(!step.profile.canReadList) emptyList() else {
            val p=step.profile
            val pre=AddressedPrecheck.forProfile(p)
            val details=if(p==AddressedFaultProfile.GM)AddressedFaultRead.gmSearchCommands()
                else ActrosRecordedDetails.searchCommands(p)
            listOf(Route(step.title,listOf(pre.opening,pre.query,p.opening,p.request).distinct(),details))
        }
        is MiniDriverStep.Field -> if(MiniFh4Read.key(step.profile)!=null){
            listOf(Route(step.title,listOf(step.profile.opening,"*608_19_02_FF","*607","*203")))
        }else{
            val first=MiniConnectionCatalog.route(step.profile)
            val second=first.diagnostic.fallback?.let{MiniConnectionCatalog.route(it)}
            listOfNotNull(first,second).mapNotNull{r->
                val read=r.diagnostic.list ?: return@mapNotNull null
                val label=if(r==first)step.title else step.title+" · резервный адрес"
                Route(label,listOfNotNull(r.adapter.opening,r.diagnostic.next,read))
            }
        }
        is MiniDriverStep.Trailer -> if(step.wabco)emptyList() else {
            val commands=KnorrRead.searchCommands()
            listOf(Route("Knorr TEBS · ISO 7638",commands.take(6),commands.drop(6)))
        }
    }

    fun trailer():Entry {
        val plan=MiniDriverPlan.trailer(false)
        return Entry(plan,routes(plan.primary.single()))
    }

    fun entries(make:String?,index:Map<TruckCandidate,List<DriverFamily>>):List<Entry> {
        val cache=mutableMapOf<MiniDriverStep,List<Route>>()
        val vehicles=MiniFieldKind.brands(index.keys).filter{make==null || it.maker==make}.flatMap { brand ->
            val groups=index[brand].orEmpty()
            val models=MiniFieldKind.models(brand.maker)
            if(models.isEmpty()) groups.flatMap{it.plans.values.flatten()}
            else models.flatMap{kind->kind.choices(groups).map{it.second}}
        }.distinct().flatMap{listOfNotNull(it,it.standaloneChassis())}
        val special=when(make){
            null -> MiniJ1587Auto.plans+MiniDriverPlan.manK3
            "MAN" -> listOf(MiniDriverPlan.manK3)
            else -> emptyList()
        }
        val uds=if(make==null)MiniUdsAuto.plans.values else MiniUdsAuto.forBrand(make)
        return (vehicles+special+uds).mapNotNull{plan->
            val options=(plan.primary+plan.selectableExtra()).flatMap{step->
                cache.getOrPut(step){routes(step)}
            }
            if(options.isEmpty())null else Entry(plan,options)
        }
    }

    fun find(entries:List<Entry>,query:String):List<Hit>{
        val words=if(query.trim().startsWith("*"))listOf(query.trim()) else query.trim().split(Regex("\\s+")).filter{it.isNotBlank()}
        return entries.mapNotNull { entry ->
            val pending=words.filterNot{entry.plan.title.contains(it,true)}
            val matches=if(pending.isEmpty())entry.routes else entry.routes.filter{route->
                pending.all{word->route.label.contains(word,true) || route.commands.any{it.contains(word,true)} ||
                    route.conditional.any{it.contains(word,true)}}
            }
            matches.firstOrNull()?.let{Hit(entry.plan,it,matches.size)}
        }
    }
}
