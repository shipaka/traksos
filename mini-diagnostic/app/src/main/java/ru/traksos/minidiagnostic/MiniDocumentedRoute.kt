package ru.traksos.minidiagnostic

/**
 * North American J1962 Type A, OBD13, straight-through CDP+ connection only.
 * Year narrows the offer. The operator must match the hardware variant.
 * Volvo VN/VHD/VAH §3 (04/2023) fig 3 and SAE J1939 Control Data Link:
 * https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2023/maint-1567837-volvo-section-3-vecu4-updates.pdf#page=42
 * Volvo VN/VHD/VAH VECU5 §3 (10/2024), pp. 1, 42, SAE J1939:
 * https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/volvo-section3-vecu5-final.pdf#page=42
 * Volvo VNR Electric (02/2023), SAE J1939 Control Data Link and fig 3:
 * https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/vnr-electric.pdf#page=137
 * Mack VECU5 §3 (06/2024), SAE J1939 and fig 36:
 * https://www.macktrucks.com/media/files/body-builder/2024/mack-section3-vecu5-pdf-final-1106.pdf#page=80
 * This identifies the bus only. No ECU address or successful DM1 is implied.
 */
internal enum class MiniDocumentedRoute(val variant:String) {
    VN4("США/Канада · двигатель Volvo · VECU4"),
    VN5("США/Канада · двигатель Volvo · VECU5"),
    ELECTRIC("США/Канада · VNR Electric · VECU4"),
    MACK5("США/Канада · Mack AN/GR · VECU5 · двигатель Mack");

    val line get() = CdpJ1939Route.CAN_3_11_250

    companion object {
        fun offer(v:MiniSelectedRead)=MiniReadModels.offer(v)
    }
}

internal fun MiniScanState.useDocumentedRoute(vehicle:MiniSelectedRead,option:MiniDocumentedRoute):Boolean {
    if(running || routes.isNotEmpty() || MiniDocumentedRoute.offer(vehicle)!=option)return false
    preferred=null
    routes=listOf(option.line)
    parameterReport=""
    rows=emptyList()
    focus=null
    started=false
    notice="Выбрана сеть J1939. Нажмите «Читать машину»."
    return true
}

/** A separate model choice includes both the hardware and the direct cable.
 * Generic family names never imply either. Match the entire label, not a prefix. */
internal object MiniReadModels {
    // The connector is shared. Each generation keeps its own exact label
    // and year filter so a saved VECU4 choice never becomes a VECU5.
    private data class Generation(val years:IntRange,val variant:MiniDocumentedRoute)
    private data class Connection(val make:String,val models:List<String>,val generations:List<Generation>) {
        val years=generations.flatMap{it.years}.sorted().also { years ->
            require(years.zipWithNext().all { (a,b) -> b==a+1 })
            require(generations.map{it.variant.line}.distinct().size==1)
        }
    }
    private data class Profile(val group:Connection,val model:String,val generation:Generation) {
        val make get()=group.make
        val years get()=generation.years
        val variant get()=generation.variant
        val label="$model · "+variant.variant+" · OBD13 напрямую"
    }
    private val vn4=Generation(2013..2020,MiniDocumentedRoute.VN4)
    private val connections=listOf(
        Connection("Volvo",listOf("VN","VHD","VAH"),listOf(vn4,Generation(2021..2024,MiniDocumentedRoute.VN5))),
        Connection("Volvo",listOf("VNL","VNM","VNX","VNR"),listOf(vn4)),
        // VTNA section 3 (VECU5) pp. 34, 42, 65. Separate range:
        // no 2021 transition-year inference or VN(4) carryover.
        Connection("Volvo",listOf("VNL"),listOf(Generation(2022..2024,MiniDocumentedRoute.VN5))),
        Connection("Volvo",listOf("VNR Electric"),listOf(Generation(2023..2023,MiniDocumentedRoute.ELECTRIC))),
        Connection("Mack",listOf("Anthem","Granite"),listOf(Generation(2021..2024,MiniDocumentedRoute.MACK5)))
    )
    private val profiles=connections.flatMap { group ->
        group.models.flatMap { model -> group.generations.map { Profile(group,model,it) } }
    }
    private fun match(v:MiniSelectedRead,exact:Boolean):Profile? {
        if(v.system!=null)return null
        return profiles.singleOrNull { it.make==v.make && v.year in it.years &&
            v.model==(if(exact)it.label else it.model) }
    }
    fun offer(v:MiniSelectedRead)=match(v,false)?.variant
    fun exactLabel(v:MiniSelectedRead)=match(v,false)?.label
    fun span(v:MiniSelectedRead):IntRange? {
        val p=match(v,true) ?: match(v,false) ?: return null
        return p.group.years.first()..p.group.years.last()
    }
    fun expand(truck:TruckCandidate):TruckCandidate=MiniPilotJ1939.expand(expandKnown(truck))
    private fun expandKnown(truck:TruckCandidate):TruckCandidate {
        val variants=profiles.filter{it.make==truck.maker}
        if(variants.isEmpty()){
            val base=MiniIncompleteProfiles.expand(MiniFirstRead.expand(truck))
            return when {
                base.maker=="Freightliner" && "Cascadia" in base.families ->
                    base.copy(families=(base.families+MiniNinePinRead.NEW_CASCADIA_MODEL).distinct())
                base.maker=="FAW" && "J7" in base.families ->
                    base.copy(families=(base.families+MiniNinePinRead.fawModels).distinct())
                else -> base
            }
        }
        return MiniIncompleteProfiles.expand(truck.copy(families=truck.families.flatMap { model ->
            listOf(model)+variants.filter{it.model==model}.map{it.label}
        }))
    }
    private fun profile(make:String?,model:String?)=profiles.singleOrNull{it.make==make && it.label==model}
    fun years(make:String?,model:String?):List<Int>{
        val allowed=if(MiniNinePinRead.newCascadiaLabel(make,model))MiniNinePinRead.newCascadiaYears
            else if(MiniNinePinRead.fawLabel(make,model))MiniNinePinRead.fawYears
            else MiniPilotJ1939.years(make,model) ?: MiniIncompleteProfiles.years(make,model) ?: MiniFirstRead.years(make,model) ?: profile(make,model)?.years ?: return TruckReadChoice.years
        return TruckReadChoice.years.filter{it in allowed}
    }
    fun routes(v:MiniSelectedRead?):List<CdpJ1939Route>{
        if(v==null || v.system!=null)return emptyList()
        // A European/RF candidate name is not an approval to transmit.
        // Existing NA Type-I and documented OBD13 variants keep their prior binding.
        if(MiniIncompleteProfiles.exact(v)?.nine==true)return listOf(CdpJ1939Route.CAN_6_14_250)
        val p=match(v,true) ?: return emptyList()
        return listOf(p.variant.line)
    }
    fun planEvents(routes:Set<CdpJ1939Route>)=CdpJ1939Route.entries.map {
        (if(it in routes)"CAN_PLANNED_" else "CAN_NOT_SELECTED_")+it.name
    }
}
