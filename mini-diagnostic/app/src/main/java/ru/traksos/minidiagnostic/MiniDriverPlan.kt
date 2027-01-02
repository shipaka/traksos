package ru.traksos.minidiagnostic

/** A displayed series is never a transport key. Resolve only exact, existing profiles. */
internal sealed class MiniDriverStep(val title:String){
    object IsuzuTk4:MiniDriverStep(MiniIsuzuTk4.title)
    data class Volvo(val key:String):MiniDriverStep(Routes15.get(key).title())
    data class Uds(val groupKey:String,val target:MiniUdsTarget):MiniDriverStep(target.title){
        val id="UDS500_"+groupKey+"_"+target.address
    }
    data class Man(val profile:MiniManKwp):MiniDriverStep(profile.title)
    data class Catalog500(val profile:MiniScania500):MiniDriverStep(profile.title)
    object Scania:MiniDriverStep("Электронные блоки")
    data class Address(val profile:AddressedFaultProfile):MiniDriverStep(
        profile.screenName) {
        fun operation()=Mp3Operation.Faults(profile,precheck=true,checkOnly=!profile.canReadList,
            verifyRefusalIdle=profile.canReadList)
    }
    data class Engine(val profile:MiniObdVehicle):MiniDriverStep("Двигатель и выбросы")
    data class Network(val route:CdpJ1939Route,val scope:String):MiniDriverStep(when {
        scope.startsWith("DUAL_") && scope.endsWith("_CD") -> "Диагностическая сеть C/D"
        scope.startsWith("DUAL_") && scope.endsWith("_FG") -> "Сеть шасси F/G"
        else -> "Общий опрос блоков"
    })
    data class Field(val profile:CdpBtBenchProfile):MiniDriverStep(
        if(profile==CdpBtBenchProfile.SCANIA_S_ENGINE_18)"Двигатель"
        else if(profile==CdpBtBenchProfile.SCANIA_S_COORDINATOR)"Координатор"
        else if(profile==CdpBtBenchProfile.VOLVO_FH4_EBS)"Тормоза EBS · UDS"
        else if(profile==CdpBtBenchProfile.VOLVO_FH4_ENGINE)"Двигатель EMS · UDS"
        else "Двигатель · проверка связи")
    data class Trailer(val wabco:Boolean):MiniDriverStep(if(wabco)"WABCO TEBS E · проверка связи" else "Knorr TEBS · чтение ошибок")
}

internal data class MiniDriverPlan private constructor(val truck:MiniSelectedRead?,
    val primary:List<MiniDriverStep>,val extra:List<MiniDriverStep>,
    val requirement:String,val additionalCheck:String,val fieldKind:MiniFieldKind?=null,val chassisOnly:Boolean=false,
    val block:Block?=null,val pgrSeven:Boolean=false,
    val diagram:MiniVerifiedNetworkChoice?=null,val engineDiagram:MiniEngineDiagram?=null,
    val socket:MiniDriverSockets.Socket?=null,val standard:MiniJ1587Auto?=null,val udsGroup:MiniUdsGroup?=null){
    data class Block(val step:MiniDriverStep,val title:String,val scaniaAddress:String?=null,
        val pass:ScaniaS6.Pass=ScaniaS6.Pass.TRUCK)
    fun eight():Block?=if(scaniaSeven()!=null)
        Block(MiniDriverStep.Scania,"8 блоков по записи",pass=ScaniaS6.Pass.EIGHT) else null
    fun directChoice(id:String?):Block? {
        if(id==null || !ScaniaS6.directAllowed(id))return null
        val one=blocks().singleOrNull{it.step==MiniDriverStep.Scania && it.scaniaAddress==id} ?: return null
        return one.copy(title=one.title+" · сразу ошибки",pass=ScaniaS6.Pass.DIRECT)
    }

    val scaniaPass get()=if(pgrSeven)ScaniaS6.Pass.SEVEN else block?.pass ?: ScaniaS6.Pass.TRUCK
    val manualScania get()=scaniaPass==ScaniaS6.Pass.DIRECT
    fun blocks():List<Block> {
        if(socket?.mode==MiniDriverSockets.Mode.LEGACY || udsGroup!=null || standard!=null || isManK3)return if(block==null)primary.map{Block(it,it.title)} else emptyList()
        if(requiresMaster || socket!=null || block!=null || truck==null || chassisOnly || pgrSeven)return emptyList()
        return (primary+selectableExtra()).flatMap { step ->
            when(step){
                is MiniDriverStep.Volvo -> if(step in MiniFh4Read.more)listOf(Block(step,step.title)) else emptyList()
                is MiniDriverStep.Catalog500 -> listOf(Block(step,step.title))
                MiniDriverStep.Scania -> ScaniaS6.trucks().map { id ->
                    Block(step,ScaniaS6.candidateTitle(id),id)
                }
                is MiniDriverStep.Address -> if(step.profile.canReadList)
                    listOf(Block(step,step.title)) else emptyList()
                is MiniDriverStep.Field -> if(step.profile==CdpBtBenchProfile.SCANIA_S_ENGINE_18 ||
                    step.profile==CdpBtBenchProfile.SCANIA_S_COORDINATOR || MiniFh4Read.key(step.profile)!=null)
                    listOf(Block(step,step.title)) else emptyList()
                else -> emptyList()
            }
        }
    }

    fun selectableExtra()=extra.filter{it is MiniDriverStep.Catalog500 || it is MiniDriverStep.Volvo}
    fun scaniaSeven():MiniDriverPlan? {
        val v=truck ?: return null
        if(pgrSeven || block!=null || chassisOnly || v.system!=null ||
            primary.singleOrNull()!=MiniDriverStep.Scania || !MiniScaniaRead.supported(v) ||
            this!=forTruck(v))return null
        return MiniDriverPlan(v,listOf(MiniDriverStep.Scania),emptyList(),
            "Для Scania P/G/R прежнего поколения. Двигатель, тормоза, приборы, подвеска, подготовка воздуха, видимость и координатор. "+
            "Только прямой кабель и штатная 16-контактная колодка. Круглый переходник Scania/DAF не подходит.",
            "",pgrSeven=true)
    }

    fun onlyBlock(choice:Block):MiniDriverPlan? {
        if(socket?.mode==MiniDriverSockets.Mode.LEGACY){
            if(choice !in blocks())return null
            return copy(primary=listOf(choice.step),block=choice)
        }
        if(udsGroup!=null || standard!=null || isManK3){
            val group=if(udsGroup!=null)MiniUdsAuto.plans[udsGroup.key] ?: return null else if(standard!=null)MiniDriverPlan.standard(standard) else manK3
            if(this!=group || choice !in blocks())return null
            return copy(primary=listOf(choice.step),block=choice)
        }
        val v=truck ?: return null
        if(choice !in blocks() && choice!=eight() && choice!=directChoice(choice.scaniaAddress))return null
        val check=when(choice.step){
            is MiniDriverStep.Volvo -> MiniFh4Read.extended
            is MiniDriverStep.Catalog500 -> MiniScania500Route.note
            MiniDriverStep.Scania -> when(choice.pass){
                ScaniaS6.Pass.EIGHT -> "Подтвердите Scania P/G/R и сервисную сеть 250 кбит/с на 6/14. Только двигатель, тормоза, приборы, подвеска, воздух, свет, координатор и климат."
                ScaniaS6.Pass.DIRECT -> "Отдельная проба только на подтверждённой сети Scania P/G/R 250 кбит/с, 6/14. Запросим список без проверки ID. Исполнение блока и расшифровка не подтверждены."
                else -> "Scania P/G/R · проверьте штатный разъём и подходящий кабель. Название блока предварительное."
            }
            is MiniDriverStep.Address -> MiniChassisApplications.mp3Check(v).ifBlank {
                "Только Actros MP3 со штатным диагностическим разъёмом." }+" После опознавания запросим список ошибок выбранного блока."
            is MiniDriverStep.Field -> if(MiniFh4Read.key(choice.step.profile)!=null) MiniFh4Read.note else
                (if(v.model==MiniChassisExpansion.s620)MiniChassisExpansion.s620Note else "Только Scania S 2018 с DC16. Пробное чтение.")+
                if(choice.step.profile==CdpBtBenchProfile.SCANIA_S_ENGINE_18)
                    " Если двигатель не ответит, возможна проверка его резервного адреса." else ""
            else -> return null
        }
        return MiniDriverPlan(v,listOf(choice.step),emptyList(),check,"",block=choice)
    }
    val isManK3 get()=primary.firstOrNull() is MiniDriverStep.Man
    val isVolvo get()=standard==null && (block==null || socket?.mode==MiniDriverSockets.Mode.LEGACY) && primary.firstOrNull() is MiniDriverStep.Volvo
    val requiresMaster get()=socket?.workshop==true || (isVolvo && socket==null) || diagram!=null || engineDiagram!=null || manualScania
    val discoversNetwork get()=socket?.mode==MiniDriverSockets.Mode.DISCOVERY
    fun permitted(master:Boolean):Boolean = (!requiresMaster || master) && current()
    val isTk4 get()=primary.singleOrNull()==MiniDriverStep.IsuzuTk4
    val modelLabel get()=if(socket!=null)requireNotNull(truck).model.let{model->
        if(socket.title.startsWith(model+" · ") || socket.title==model)socket.title else model+" · "+socket.title
    }
        else if((primary.singleOrNull() as? MiniDriverStep.Network)?.scope=="RENAULT_PREMIUM_DXI_E4")
            "Premium · Lander / Distribution DXi · Евро-4"
        else if(engineDiagram!=null)engineDiagram.vehicle.model+" · "+engineDiagram.label else if(diagram!=null)diagram.vehicle.model+" · "+diagram.label else if(isTk4)"ELF · ABS TK4-24" else when(truck?.let{MiniIsuzuField.fieldProfile(it)}){
        CdpBtBenchProfile.ISUZU_F_ENGINE -> "Forward · 4HK1"
        CdpBtBenchProfile.ISUZU_N_ENGINE -> "ELF · 4HK1TS"
        else -> if(truck?.let{MiniIncompleteProfiles.exact(it)}?.let{!it.nine && it.make!="MAN"}==true)
            truck.model.substringBefore(" · ")
        else if(truck?.let{MiniAdditionalJ1939.isuzu(it)}==true && primary.singleOrNull() is MiniDriverStep.Network)
            MiniFieldNetwork.ISUZU_PSI_2021.equipment else (truck?.let{MiniEuropeanRoutes.displayLabel(it) ?: it.model}).orEmpty().replace(" · J1939 CAN2","")
        .replace(" · штатный OBD J1939 напрямую"," · штатный разъём")
        .replace(" · OBD13 напрямую"," · штатный 16-контактный разъём")
    }
    val title get()=if(udsGroup!=null)udsGroup.title+" · "+(block?.title ?: (if(udsGroup.wwh)"WWH-OBD" else "UDS · "+primary.size))
        else if(isManK3)"MAN TGX · K-line X200 · "+(block?.title ?: ("Блоков "+primary.size)) else standard?.let{"J1708 · "+(block?.title ?: it.title)} ?: truck?.let { it.make+" · "+modelLabel+" · "+it.yearLabel+(if(pgrSeven)" · 7 блоков" else if(chassisOnly)" · только сеть шасси" else block?.let{" · "+it.title}.orEmpty()) }
        ?: if(isFNetwork) MiniFieldKind.FORWARD.title+" · "+MiniFieldNetwork.ISUZU_F_B67.equipment
            else fieldKind?.title ?: primary.first().title
    val isFNetwork get()=truck==null && fieldKind==MiniFieldKind.FORWARD && primary.singleOrNull()==MiniFieldNetwork.fStep
    fun steps(confirmed:Boolean)=if(confirmed)primary+extra else primary
    fun acceptsHeld(extra:Boolean)=steps(extra).all{ step ->
        when(step){
            is MiniDriverStep.Uds, is MiniDriverStep.Man, is MiniDriverStep.Catalog500, is MiniDriverStep.Volvo, is MiniDriverStep.Network, is MiniDriverStep.Field,
            is MiniDriverStep.Engine, MiniDriverStep.IsuzuTk4 -> true
            is MiniDriverStep.Address -> step.operation().canReuseLink
            MiniDriverStep.Scania, is MiniDriverStep.Trailer -> false
        }
    }

    /** Recheck the selected address, scope and journal binding before borrowing a live socket. */
    fun matchesHeld(op:Mp3Operation.Faults,events:List<String>,selection:String):Boolean {
        val v=truck ?: return false
        return op.canReuseLink && current() && selection==v.label &&
            primary.filterIsInstance<MiniDriverStep.Address>().any{it.operation()==op} &&
            events==v.journalEvents(op.profile,op.checkOnly)
    }

    fun forSpan(years:IntRange):MiniDriverPlan {
        val v=requireNotNull(truck)
        require(v.span==null && years.first<years.last && v.year==years.last && !requiresMaster)
        return copy(truck=v.inSpan(years))
    }
    fun current():Boolean = when {
        udsGroup!=null -> MiniUdsAuto.plans[udsGroup.key]?.let{full->
            if(block==null)this==full else full.onlyBlock(block)==this
        }==true
        isManK3 -> if(block==null)this==manK3 else manK3.onlyBlock(block)==this
        standard!=null -> MiniDriverPlan.standard(standard).let{full->
            if(block==null)full==this else full.onlyBlock(block)==this
        }
        socket!=null -> MiniDriverSockets.valid(this)
        isVolvo -> truck!=null && volvo(truck)==this
        pgrSeven -> truck!=null && forTruck(truck)?.scaniaSeven()==this
        block!=null -> truck!=null && forTruck(truck)?.onlyBlock(block)==this
        chassisOnly -> truck!=null && forTruck(truck)?.standaloneChassis()==this
        engineDiagram!=null -> engineDiagram in MiniEngineDiagram.choices(engineDiagram.vehicle) && this==byEngineDiagram(engineDiagram)
        diagram!=null -> diagram.valid() && this==byDiagram(diagram)
        isTk4 -> this==tk4()
        truck!=null -> forTruck(truck)==this
        isFNetwork -> isuzuFNetwork()==this
        fieldKind!=null -> field(fieldKind)==this
        else -> (primary.singleOrNull() as? MiniDriverStep.Trailer)?.let{trailer(it.wabco)==this}==true
    }
    // A separate operator choice. Never proceed to a second bus after an interrupted read.
    fun standaloneChassis():MiniDriverPlan? {
        val v=truck ?: return null
        if(socket!=null || requiresMaster || chassisOnly || v.system!=null || v.make !in setOf("Volvo","Mack","Kenworth","Peterbilt"))return null
        val step=extra.singleOrNull() as? MiniDriverStep.Network ?: return null
        if(step.route!=CdpJ1939Route.CAN_3_11_250 || additionalCheck.isBlank())return null
        val profile=MiniChassisLinks.find(v)
        if(profile!=null){
            if(primary.singleOrNull()!=profile.primary || step!=profile.secondary)return null
        }else if(!MiniProtocolSearch.paired(this))return null
        if(MiniAutoRead.networkPlan(v,listOf(step.route),null) !is MiniAutoRead.Network)return null
        val pair=if(profile?.round==true)"F/G через переходник на 3/11" else "3/11 прямого кабеля"
        val note="Отдельный опрос J1939 · $pair · 250 кбит/с. Первую линию не открываем. "+
            "Сверьте исполнение машины и кабель для исходного плана.\n"+requirement+"\n"+additionalCheck
        return MiniDriverPlan(v,listOf(step),emptyList(),note,"",chassisOnly=true)
    }
    companion object {
        fun uds(group:MiniUdsGroup):MiniDriverPlan {
            require(group in MiniUdsAuto.groups)
            return MiniDriverPlan(null,group.targets.map{MiniDriverStep.Uds(group.key,it)},
                emptyList(),group.note,"",udsGroup=group)
        }
        val manK3:MiniDriverPlan by lazy {
            MiniDriverPlan(null,MiniManKwp.entries.map{MiniDriverStep.Man(it)},emptyList(),MiniManSelection.note,"")
        }
        fun standard(group:MiniJ1587Auto)=MiniDriverPlan(null,group.steps,emptyList(),
            group.note+if(group==MiniJ1587Auto.ALL)" Полный опрос может занять несколько минут. Его можно остановить." else "",
            "",standard=group)
        fun byEngineDiagram(choice:MiniEngineDiagram) = MiniDriverPlan(choice.vehicle,
            listOf(choice.step),emptyList(),choice.requirement,"",engineDiagram=choice)
        fun byDiagram(choice:MiniVerifiedNetworkChoice) = MiniDriverPlan(choice.vehicle,
            listOf(choice.step),emptyList(),choice.requirement,"",diagram=choice)
        // This is a separate, explicitly chosen ABS profile. No engine, ESC or network fallback.
        fun tk4():MiniDriverPlan {
            val isuzu=MiniTruckPicker.candidates.single{it.maker=="Isuzu"}
            val truck=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,isuzu,"N series",2016,TruckSystem.BRAKES))
            return MiniDriverPlan(truck,listOf(MiniDriverStep.IsuzuTk4),emptyList(),MiniIsuzuTk4.check,"")
        }
        fun isuzuFNetwork()=MiniDriverPlan(null,listOf(MiniFieldNetwork.fStep),emptyList(),
            MiniFieldNetwork.fOffer.note,"",MiniFieldKind.FORWARD)
        fun field(model:MiniFieldKind)=MiniDriverPlan(null,listOf(MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO)),
            emptyList(),MiniIsuzuField.check,"",model)
        fun trailer(wabco:Boolean)=MiniDriverPlan(null,listOf(MiniDriverStep.Trailer(wabco)),emptyList(),
            "Убедитесь, что установлен "+(if(wabco)"WABCO TEBS E. Проверяем только связь. Для этого режима нужен передний разъём, боковая розетка не подходит." else "Knorr TEBS.")+
                " Нужен совместимый адаптер ISO 7638 для ISO 11992.","")
        fun volvo(v:MiniSelectedRead):MiniDriverPlan? {
            val steps=MiniVolvoBatch.steps(v)
            if(steps.isEmpty())return null
            return MiniDriverPlan(v,steps,emptyList(),MiniVolvoBatch.note(v),"")
        }
        fun forTruck(selection:MiniSelectedRead):MiniDriverPlan? {
            if(selection.system!=null)return null
            if(selection.span!=null)return MiniDriverRanges.resolve(selection)
            if(!MiniShacmanRead.inGeneration(selection))return null
            if (MiniCumminsApplications.reserved(selection.model)) {
                val fit = MiniCumminsApplications.find(selection) ?: return null
                val offer = fit.offer()
                if (selection.addressedProfiles().isNotEmpty() ||
                    MiniAutoRead.networkPlan(selection,offer.routes,null) !is MiniAutoRead.Network) return null
                val step = MiniDriverStep.Network(offer.routes.single(),offer.scope)
                return MiniDriverPlan(selection,listOf(step),emptyList(),fit.note,"")
            }
            // Only exact driver entries can select the documented harness.
            if (MiniChassisLinks.lookup(selection.make,selection.model) != null) {
                val p = MiniChassisLinks.find(selection) ?: return null
                if (selection.addressedProfiles().isNotEmpty()) return null
                val lines = listOf(p.primary,p.secondary).filterIsInstance<MiniDriverStep.Network>()
                if (lines.any { MiniAutoRead.networkPlan(selection,listOf(it.route),null) !is MiniAutoRead.Network }) return null
                return MiniDriverPlan(selection,listOf(p.primary),listOf(p.secondary),p.requirement,p.check)
            }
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
                        "Scania"->if(v.model==MiniChassisExpansion.s620)MiniChassisExpansion.s620Note
                            else "Только S 2018 с двигателем DC16. Чтение пробное."
                        "Volvo"->MiniFh4Read.note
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
                    primary.singleOrNull()==MiniDriverStep.Engine(obd) && MiniProtocolSearch.pair(v,obd,offer)){
                    // Same direct connector, independent documented network. No harness change.
                    extra.add(step)
                    additional=note+" "+MiniProtocolSearch.cable
                }
            }
            if(primary.isEmpty())return null
            if(MiniFh4Read.offered(v) && extra.isEmpty() && primary==listOf(
                    MiniDriverStep.Field(CdpBtBenchProfile.VOLVO_FH4_ENGINE),
                    MiniDriverStep.Field(CdpBtBenchProfile.VOLVO_FH4_EBS))){
                extra.addAll(MiniFh4Read.more)
                additional=MiniFh4Read.extended
            }
            if(MiniScania500Route.offered(v) && extra.isEmpty() && primary==listOf(
                    MiniDriverStep.Field(CdpBtBenchProfile.SCANIA_S_ENGINE_18),
                    MiniDriverStep.Field(CdpBtBenchProfile.SCANIA_S_COORDINATOR))){
                extra.addAll(MiniScania500.entries.map{MiniDriverStep.Catalog500(it)})
                additional=MiniScania500Route.note
            }
            if(v.make=="Mercedes-Benz" && primary.any{it is MiniDriverStep.Address})
                checks.add(MiniChassisApplications.mp3Check(v).ifBlank {
                    "Только Actros MP3 со штатным диагностическим разъёмом." }+" После опознавания запросим ошибки на 14 адресах. Ещё два адреса проверим только на связь. Некоторые блоки могут отсутствовать.")
            if(scania && !ScaniaS6.documentedModel(v.model,v.year))ScaniaS6.equipment(v.model,v.year).takeIf{it.isNotBlank()}?.let{checks.add(it)}
            if(scania)checks.add("Сверьте сервисную сеть Scania P/G/R 250 кбит/с, контакты 6/14 и прямой кабель. Не использовать переходник 5/9.")
            return MiniDriverPlan(v,primary,extra,checks.joinToString("\n"),additional)
        }
        fun canContinue(result:MiniBenchResult)=!result.transportIssue && !result.journalIssue &&
            (result.outcome==MiniBenchOutcome.SPP_CONNECTED ||
                result.outcome==MiniBenchOutcome.SPP_NO_ECU_DATA ||
                (result.outcome==MiniBenchOutcome.FAILED && result.addressedCleanRefusal))

        fun exactCandidates(make:TruckCandidate,series:MiniVehicleSeries,year:Int):List<MiniDriverPlan> =
            series.exactModels.filter{it in make.families}.mapNotNull{m->
                if(year !in MiniCumminsApplications.years(make.maker,m))null
                else MiniSelectedRead.truck(VehicleKind.TRUCK,make,m,year,null)?.let{forTruck(it)}
            }

        fun candidates(make:TruckCandidate,series:MiniVehicleSeries,year:Int):List<MiniDriverPlan>{
            // Do not infer a new model from horsepower. For a common route prefer
            // the supported series key, retaining different wiring requirements.
            return exactCandidates(make,series,year).distinctBy(MiniDriverRanges::path)
        }
    }
}

internal object MiniMasterAccess {
    fun permits(master:Boolean,active:Boolean,sameAccount:Boolean,now:Long,expires:Long)=
        master && active && sameAccount && now>0 && expires>now
}
