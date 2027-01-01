package ru.traksos.minidiagnostic

/**
 * Additional exact driver choices. No vehicle year, body, bare family name or
 * part-number hint selects a bus. Sources and limits in docs/PROJECT_MAP.md.
 */
internal object MiniCumminsApplications {
    private const val MAKE = "КамАЗ"
    private const val TAG = " · Cummins "
    val route = CdpJ1939Route.CAN_6_14_250

    enum class Series(val euro: Int, val ecu: String, val years: IntRange) {
        E3(3,"CM2150C",2008..2012),
        E4(4,"CM2150E",2013..2015),
        E5(5,"CM2880",2016..2021)
    }
    data class Variant(val model: String, val engine: String, val series: Series) {
        val label = model + TAG + engine + " · " + series.ecu + " · Евро-" + series.euro
        val note = "Проверьте по табличке и документам машины · " + MAKE + " " + label +
            ". Год только ограничивает поиск. " +
            "Только чёрная колодка Deutsch 9 Type I с подтверждённой диагностической J1939 двигателя " +
            "на C/D, 250 кбит/с. Сверьте питание, массу и отдельный переходник C → 6, D → 14 CDP+. " +
            "При неизвестной схеме, зелёной Type II, OBD, J1708 или K-line не запускать. " +
            "Наличие ЭБУ не гарантирует ответы DM1 и DM2."
        fun offer() = MiniSelectedSae.Offer(listOf(route),note,"KAMAZ_" + series.ecu + "_TYPE1")
    }

    val variants = buildList {
        fun bind(series: Series, engine: String, models: String) {
            for (model in models.split(' ')) add(Variant(model,engine,series))
        }
        bind(Series.E3,"4ISBe 185","4308 43253 43255")
        bind(Series.E3,"6ISBe 210","43253 43255")
        bind(Series.E3,"6ISBe 245","4308")
        bind(Series.E3,"6ISBe 285","53605 5308 65115")
        bind(Series.E3,"6ISBe 300","65115 6540")
        bind(Series.E3,"6ISBe 300 REPTO","65115")
        bind(Series.E4,"ISB4.5e4 185","4308 43253 43255")
        bind(Series.E4,"ISB6.7e4 300","5308 53605 65115")
        bind(Series.E4,"ISB6.7e4 300 REPTO","53605 65115 6540")
        // The catalogue specifies the family only for these two chassis.
        bind(Series.E4,"ISB6.7e4","65116 65117")
        bind(Series.E5,"ISB6.7E5 250","4308 43253 43255 43501")
        bind(Series.E5,"ISB6.7E5 285","43502")
        bind(Series.E5,"ISB6.7E5 300","53605 65115 43118 65111")
        bind(Series.E5,"ISB6.7E5 300 REPTO","53605 65115")
        bind(Series.E5,"ISB6.7E5","65116 65117")
    }
    private val byLabel = variants.associateBy { it.label }.also { require(it.size == variants.size) }

    // A common Type I read is valid only for the complete, closed set of
    // configurations of this model, year window and ECU family.
    private val shared = variants.groupBy{it.model to it.series}.values.filter{it.size>1}
        .associate { group ->
            val joint=group.first().copy(engine=group.joinToString(" / "){it.engine})
            joint.label to (joint to group)
        }

    fun common(choices:List<MiniDriverPlan>,v:MiniSelectedRead):MiniDriverPlan? {
        val fit=byLabel[v.model] ?: return null
        val (group,members)=shared.values.singleOrNull{fit in it.second} ?: return null
        val covered=choices.filter{p->p.truck?.let{find(it)} in members}
        if(covered.mapNotNull{it.truck?.let(::find)}.toSet()!=members.toSet() ||
            covered.any{p->p.truck?.year!=v.year || p.extra.isNotEmpty() ||
                p.primary!=listOf(MiniDriverStep.Network(route,group.offer().scope))})return null
        val truck=TruckCandidate(MAKE,listOf(group.label))
        return MiniSelectedRead.truck(VehicleKind.TRUCK,truck,group.label,v.year,null)?.let{MiniDriverPlan.forTruck(it)}
    }

    fun expand(make: TruckCandidate): TruckCandidate {
        if (make.maker != MAKE) return make
        val labels = byLabel.keys.filter { MiniTruckPicker.exclusionReason(MAKE,it) == null }
        return make.copy(families = (make.families + labels).distinct())
    }
    fun hasModel(make: String, model: String) = make == MAKE && model in byLabel
    // A corrupted, wrong-make or out-of-window qualified label must never
    // fall through to a generic network offer.
    fun reserved(model: String) = model in byLabel ||
        (model.substringBefore(TAG).all { it in '0'..'9' } && TAG in model && " · CM" in model)
    fun find(v: MiniSelectedRead): Variant? = (byLabel[v.model] ?: shared[v.model]?.first)?.takeIf {
        v.make == MAKE && v.system == null && v.year in it.series.years
    }
    fun years(make: String, model: String) =
        if (hasModel(make,model)) byLabel.getValue(model).series.years.toList()
        else MiniChassisLinks.years(make,model)
}
