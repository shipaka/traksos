package ru.traksos.minidiagnostic

/**
 * Independent, documented procedures sharing one physical harness. Never add
 * another line because an ECU stayed silent, or reinterpret OBD as J1939.
 * See docs/PROJECT_MAP.md for equipment, model windows and connector sources.
 */
internal object MiniProtocolSearch {
    private val chassis=CdpJ1939Route.CAN_3_11_250
    private const val mackScope="MACK_V4_OBD13_311"
    const val cable="Для второго этапа подтвердите отдельную сеть J1939 на 3/11, 250 кбит/с. Прямой кабель должен раздельно проводить обе пары 6/14 и 3/11."
    // Mack VECU4, section 3, pp.17 and 79. Diesel MP7/MP8 per original application.
    fun mackFour(v:MiniSelectedRead):MiniSelectedSae.Offer? {
        val app=MiniObdApplications.find(v) ?: return null
        if(app.profile!=MiniObdVehicle.MACK_V4)return null
        return MiniSelectedSae.Offer(listOf(chassis),app.equipment+
            " Подтвердите отдельную J1939 на 3/11, 250 кбит/с и прямой кабель CDP+.",mackScope)
    }

    /** Prefer the exact documented generation. Never use a trim suffix by itself. */
    fun pair(v:MiniSelectedRead,obd:MiniObdVehicle,offer:MiniSelectedSae.Offer):Boolean {
        if(v.system!=null || offer.routes.singleOrNull()!=chassis || MiniObdVehicle.offer(v)!=obd)return false
        if(offer!=MiniSelectedSae.offer(v))return false
        val variant=MiniDocumentedRoute.offer(v)
        return when(offer.scope){
            mackScope -> obd==MiniObdVehicle.MACK_V4 && offer==mackFour(v)
            "DOCUMENTED_OFFER" -> when(variant){
                MiniDocumentedRoute.VN4 -> obd in setOf(MiniObdVehicle.VOLVO_VN,
                    MiniObdVehicle.VOLVO_VHD,MiniObdVehicle.VOLVO_VAH) &&
                    (v.model!="VNR" || v.year>=2018)
                MiniDocumentedRoute.VN5 -> obd==MiniObdVehicle.VOLVO_V5
                MiniDocumentedRoute.MACK5 -> obd==MiniObdVehicle.MACK_AN || obd==MiniObdVehicle.MACK_GR
                else -> false
            }
            "BOUND_VARIANT" -> v.model.endsWith(" · OBD13 напрямую") &&
                (v.model.substringBefore(" · ")!="VNR" || v.year>=2018) &&
                MiniReadModels.routes(v)==listOf(chassis) && obd in setOf(MiniObdVehicle.VOLVO_VN,
                    MiniObdVehicle.VOLVO_VHD,MiniObdVehicle.VOLVO_VAH,MiniObdVehicle.VOLVO_V5,
                    MiniObdVehicle.MACK_AN,MiniObdVehicle.MACK_GR)
            "EXACT_OFFER" -> MiniNinePinRead.fawLabel(v.make,v.model) &&
                obd in setOf(MiniObdVehicle.FAW_J7,MiniObdVehicle.FAW_J6V)
            else -> false
        }
    }

    // Only the review choice is preselected. Approval is always fresh and
    // invalidated by a change of vehicle, cable, selection or adapter.
    fun paired(plan:MiniDriverPlan):Boolean {
        val v=plan.truck ?: return false
        MiniChassisLinks.find(v)?.let { return MiniChassisLinks.paired(plan,it) }
        val extra=plan.extra.singleOrNull() ?: return false
        return when(extra){
            is MiniDriverStep.Network -> {
                val engine=plan.primary.singleOrNull() as? MiniDriverStep.Engine ?: return false
                val offer=MiniSelectedSae.offer(v) ?: return false
                extra==MiniDriverStep.Network(chassis,offer.scope) && pair(v,engine.profile,offer)
            }
            is MiniDriverStep.Engine -> extra.profile==MiniObdVehicle.ACTROS &&
                MiniObdVehicle.offer(v)==extra.profile && plan.primary.isNotEmpty() &&
                plan.primary.all{it is MiniDriverStep.Address}
            else -> false
        }
    }

    /** Step results have protocol-qualified IDs. A later partial or empty
     * session must not discard a code already displayed. */
    fun merge(rows:List<MiniScanBlock>,blocks:List<MiniScanBlock>):List<MiniScanBlock>{
        val byKey=rows.associateByTo(linkedMapOf()){it.id}
        for(block in blocks){
            val old=byKey[block.id]
            if(old==null || old.codes.isEmpty() || block.complete || block.codes.isNotEmpty())
                byKey[block.id]=block
        }
        return byKey.values.toList()
    }
}
