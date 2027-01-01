package ru.traksos.minidiagnostic

/**
 * One network explicitly identified by a master from the chassis and harness diagrams.
 * An option is not a saved consent. No generic fallback, no retry at another speed.
 * Sources and equipment boundaries in docs/PROJECT_MAP.md, #447.
 */
internal data class MiniVerifiedNetworkChoice private constructor(
    val vehicle: MiniSelectedRead,
    val route: CdpJ1939Route,
    val scope: String,
    val label: String,
    val check: String
) {
    val step get() = MiniDriverStep.Network(route, scope)
    val requirement get() = check + "\nПо схеме именно этой машины проверьте доступ к диагностике J1939, " +
        "полярность H/L, питание, массы и кабель. На стороне CDP+ нужна пара " + route.label +
        ". Если скорость или назначение линии неизвестны, отмените чтение. " +
        "Опросим только эту сеть. Ответы DM1 и DM2 на машине ещё не проверены."

    fun events(actual: MiniDriverStep.Network): List<String> {
        require(actual == step && valid())
        val one = MiniSelectedSae.Offer(listOf(route), check, scope)
        return vehicle.journalEvents() + one.events(one.routes, true, true) +
            "J1939_DIAGRAM_CONFIRMED"
    }

    fun valid() = this in choices(vehicle) || this in documented(vehicle) || this==separatePgr(vehicle)

    companion object {
        private val makers by lazy { MiniTruckPicker.candidates.associateBy { it.maker } }

        // An existing SAE pilot, separate from the OEM 66A session. Even with
        // the same adapter pins this requires a new cable/line confirmation.
        fun separatePgr(v:MiniSelectedRead):MiniVerifiedNetworkChoice? {
            if(v.system!=null || !MiniSelectedSae.scania(v) ||
                MiniSelectedRead.truck(VehicleKind.TRUCK,makers[v.make],v.model,v.year,null)!=v)return null
            val offer=MiniSelectedSae.offer(v) ?: return null
            if(offer.scope!="SCANIA_PGR" || offer.routes!=listOf(low) ||
                !offer.allows(listOf(low),true,true))return null
            val resolved=MiniAutoRead.networkPlan(v,offer.routes,null) as? MiniAutoRead.Network ?: return null
            if(resolved.routes!=setOf(low))return null
            return MiniVerifiedNetworkChoice(v,low,offer.scope,"Отдельный опрос · 6/14 · 250 кбит/с",offer.note)
        }

        // Separate from the normal automatic index. One explicitly checked
        // service lead per run. Do not copy a protocol from a sibling model.
        fun documented(v:MiniSelectedRead):List<MiniVerifiedNetworkChoice> {
            val row=MiniServiceEvidence.row(v.make,v.model)
            if(row==null && !MiniServiceNetwork.has(v.make,v.model))return emptyList()
            val manufacturer=makers[v.make] ?: return emptyList()
            if(v.system!=null || MiniSelectedRead.truck(VehicleKind.TRUCK,manufacturer,v.model,v.year,null)!=v ||
                !MiniShacmanRead.inGeneration(v) || v.addressedProfiles().isNotEmpty() ||
                v.year !in MiniVehicleSeriesCatalog.validYears(v.make,v.model,MiniReadModels.years(v.make,v.model)) ||
                MiniDriverPlan.forTruck(v)!=null || MiniSelectedSae.offer(v)!=null || choices(v).isNotEmpty())return emptyList()
            // Never fill a gap outside a documented range with the generic lead.
            val offer=(if(row!=null) MiniServiceEvidence.offer(v) else MiniServiceNetwork.offer(v)) ?: return emptyList()
            if(v.make=="Scania" && row==null)return emptyList()
            return offer.routes.mapNotNull { line ->
                if(line !in direct || !offer.allows(listOf(line),true,true))return@mapNotNull null
                val plan=MiniAutoRead.networkPlan(v,listOf(line),null) as? MiniAutoRead.Network
                if(plan?.routes!=setOf(line))return@mapNotNull null
                val label=when(row?.family) {
                    MiniServiceEvidence.Family.TYPE1 -> "Deutsch 9 Type I"
                    MiniServiceEvidence.Family.TYPE2 -> "Deutsch 9 Type II"
                    MiniServiceEvidence.Family.R49 -> "R49 · при наличии J1939-73"
                    null -> "Отдельный сервисный кабель"
                }
                MiniVerifiedNetworkChoice(v,line,offer.scope,"$label · ${line.kbps} кбит/с",offer.note)
            }
        }

        private val low = CdpJ1939Route.CAN_6_14_250
        private val high = CdpJ1939Route.CAN_6_14_500
        private val direct = listOf(low, high)

        // MAZ dump truck catalogue. Retain the full Cyrillic index, including the final three digits.
        private val maz = buildMap {
            for (n in listOf(520,521,580,581)) put("5550С3-$n-000", "ЯМЗ-53623.10")
            for (n in listOf(520,580)) put("5550С5-$n-021", "ЯМЗ-53603.10")
            for (n in listOf(520,521,522,524,525,535,580,581,582,584)) put("6501С5-$n-000", "ЯМЗ-53603.10")
        }
        // Ural factory table 19–21, 31–33, 41–43, 52–54. Do not mix with 65654.
        private val ural = mapOf(
            "55571" to "55571-1ХХХ-70, 55571-5ХХХ-70 или 55571-1ХХХ-78",
            "43203" to "43203-1ХХХ-71 или 43203-1ХХХ-79",
            "43204" to "43204-1ХХХ-70, 43204-1ХХХ-78 либо 43204-5ХХХ-70А04"
        )
        private val makes = setOf("МАЗ","Урал","ГАЗ","Xcmg","Shacman","International","Freightliner") + MiniChassisServiceLines.makes
        private val hanvan = setOf("Hanvan G5","Hanvan G7","Hanvan G9")
        private val black = setOf("Prostar","DuraStar","WorkStar")
        private const val straight = " Прямая диагностическая колодка OBD-16, H6/L14, кабель без перекрёстных соединений."
        private const val round = " Нужен изолированный от других пар переходник C (+) → 6, D (−) → 14 CDP+."

        // Years only restrict the picker. Equipment, market and the wiring remain mandatory.
        private fun additions(make: String): Set<String> = when (make) {
            "МАЗ" -> maz.keys
            "Урал" -> ural.keys
            else -> emptySet()
        }
        private val trucks by lazy {
            MiniTruckPicker.candidates.filter { it.maker in makes }.associate { t ->
                val extra = (additions(t.maker) + MiniChassisServiceLines.models(t.maker)).filter { MiniTruckPicker.exclusionReason(t.maker,it) == null }
                t.maker to t.copy(families = (t.families + extra).distinct())
            }
        }

        fun choices(v: MiniSelectedRead): List<MiniVerifiedNetworkChoice> {
            val truck = trucks[v.make] ?: return emptyList()
            if (v.system != null || MiniSelectedRead.truck(VehicleKind.TRUCK,truck,v.model,v.year,null) != v ||
                v.addressedProfiles().isNotEmpty()) return emptyList()
            val found = mutableListOf<MiniVerifiedNetworkChoice>()
            fun add(line: CdpJ1939Route, scope: String, title: String, note: String) {
                val plan = MiniAutoRead.networkPlan(v,listOf(line),null) as? MiniAutoRead.Network ?: return
                if (plan.routes != setOf(line)) return
                found.add(MiniVerifiedNetworkChoice(v,line,scope,"$title · ${line.kbps} кбит/с",note))
            }
            fun engine(scope: String, title: String, note: String) {
                for (line in direct) add(line,scope,title,note + straight)
            }
            val model = v.model
            val year = v.year
            val offer = MiniSelectedSae.offer(v)
            // Never replace a live model's dedicated profile with a generic connection.
            if (offer == null) {
                val service = MiniChassisServiceLines.find(v)
                if (service.isNotEmpty()) {
                    if (MiniDriverPlan.forTruck(v) != null) return emptyList()
                    for (entry in service) for (line in entry.routes)
                        add(line,entry.scope,entry.label,entry.check)
                    return found
                }
                when (v.make) {
                    "МАЗ" -> if (model in maz && year in 2021..2026)
                        engine("MAZ_DUMP_530",maz.getValue(model),
                            "Только самосвал МАЗ-$model с ${maz.getValue(model)}. Сверьте полный индекс и табличку двигателя. Исключены 9- и 14-контактные колодки.")
                    "Урал" -> if (model in ural && year in 2016..2026)
                        engine("URAL_53622","ЯМЗ-53622-10",
                            "Только ${ural.getValue(model)} с ЯМЗ-53622-10, включая указанное заводом исполнение А04. Исключены ЯМЗ-65654 и автобусные варианты.")
                    "ГАЗ" -> if (model == "ГАЗель Бизнес" && year in 2011..2026)
                        engine("GAZ_BUSINESS_ISF","Cummins ISF2.8s3129T",
                            "Только грузовая ГАЗель Бизнес с Cummins ISF2.8s3129T. При двух розетках проверьте колодку двигателя. Не для ABS, бензиновых версий или ГАЗ-12.")
                    "Xcmg" -> if (model in hanvan && year in 2017..2026)
                        engine("HANVAN_EDC17","Weichai EDC17 · CAN0",
                            "Только самосвал Hanvan с Weichai EDC17. Подтвердите по схеме CAN0 от K54 (H) и K76 (L). Исключите CAN1 на 1/9 и K-линию на 7.")
                }
                return found
            }
            fun existing(line: CdpJ1939Route, tag: String, title: String, note: String = offer.note) {
                if (offer.routes.size > 1 && offer.allows(listOf(line),true,true))
                    add(line,tag,title,note)
            }
            when (v.make) {
                "ГАЗ","Урал","МАЗ" -> {
                    val fit = MiniEngineNetwork.find(v)
                    if (offer.routes == direct && (fit?.typeOne == false || MiniAdditionalJ1939.requiresConfirmedDirect(v))) {
                        for (line in direct) existing(line,offer.scope,fit?.equipment ?: if (v.make == "Урал") "ЯМЗ-536" else "Cummins ISF 2.8")
                    }
                }
                "Freightliner" -> if (model == "Cascadia" && year in 2007..2018 && offer.scope == "CASCADIA") {
                    for (bus in MiniNinePinRead.CascadiaBus.entries) {
                        val cable = MiniNinePinRead.cascadia(v,false,bus) ?: continue
                        existing(bus.route,"CASCADIA_"+bus.name,
                            if (bus.route == low) "J1939 Open · C/D" else "H1939 · C/D",
                            cable.vehicleCheck + " " + cable.cableCheck + " Не для New Cascadia.")
                    }
                }
                "International" -> {
                    val green = MiniInternationalRead.offer(v,false) ?: return emptyList()
                    // IK0800351 p.2 and IK0800080. Black C/D and green H/J are different connectors.
                    if (model in black && year in 2008..2019)
                        add(low,"INTL_0508051_CD","0508051 · чёрная C/D",
                            "Только код комплектации 0508051, чёрная Type I на 9 контактов. Не зелёная колодка." + round)
                    if (year in 2017..2026) {
                        val code = green.feature
                        val note = green.vehicleCheck + " " + green.cableCheck
                        existing(high,"INTL_${code}_CD","$code · зелёная C/D",note + " Только C/D, без перехода на H/J.")
                        existing(CdpJ1939Route.CAN_3_11_250,"INTL_${code}_HJ","$code · зелёная H/J",
                            note + " Только H/J, без перехода на C/D. F/G не использовать.")
                    }
                }
                "Shacman" -> when (offer.scope) {
                    "SHACMAN_X3" -> for (line in direct) existing(line,offer.scope,"Weichai · 1/9 через переходник")
                    "SHACMAN_ISM" -> if (year >= 2009)
                        for (line in direct) existing(line,offer.scope,"ISM · выход переходника 6/14",
                            offer.note + " Для этого опроса нужен отдельный переходник с выходом 6H/14L на CDP+.")
                    "SHACMAN_X6" -> if (year >= 2020)
                        existing(low,"X6000_CUMMINS","Cummins · 2/10 через переходник",
                            "Только Cummins с документированной диагностикой J1939 на 2/10. " +
                            "Сверьте полярность и отдельный изолированный переходник на 6H/14L CDP+. " +
                            "Прямой кабель, шлюз 6/14, КПП 3/11 и Weichai 1/9 не подходят.")
                }
            }
            return found
        }

        // Separate index. An unqualified automatic search never sees these options.
        val index: Map<TruckCandidate,List<DriverFamily>> by lazy {
            trucks.values.mapNotNull { truck ->
                val groups = truck.families.mapNotNull { model ->
                    val plans = MiniReadModels.years(truck.maker,model).associateWith { year ->
                        val v = MiniSelectedRead.truck(VehicleKind.TRUCK,truck,model,year,null)
                        if (v == null) emptyList() else choices(v).map { MiniDriverPlan.byDiagram(it) }
                    }.filterValues { it.isNotEmpty() }
                    if (plans.isEmpty()) null else DriverFamily(MiniVehicleSeries("diagram/$model",model,listOf(model)),plans)
                }
                if (groups.isEmpty()) null else truck to groups
            }.toMap()
        }
    }
}
