package ru.traksos.minidiagnostic

/**
 * North American J1962 Type A, OBD13, straight-through CDP+ connection only.
 * Year narrows the offer. The operator must match the hardware variant.
 * Volvo VN/VHD/VAH §3 (04/2023) fig 3 and SAE J1939 Control Data Link:
 * https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2023/maint-1567837-volvo-section-3-vecu4-updates.pdf#page=42
 * Volvo VNR Electric (02/2023), SAE J1939 Control Data Link and fig 3:
 * https://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/vnr-electric.pdf#page=137
 * Mack VECU5 §3 (06/2024), SAE J1939 and fig 36:
 * https://www.macktrucks.com/media/files/body-builder/2024/mack-section3-vecu5-pdf-final-1106.pdf#page=80
 * This identifies the bus only. No ECU address or successful DM1 is implied.
 */
internal enum class MiniDocumentedRoute(val variant:String) {
    VN4("США/Канада · двигатель Volvo · VECU4"),
    ELECTRIC("США/Канада · VNR Electric · VECU4"),
    MACK5("США/Канада · Mack AN/GR · VECU5 · двигатель Mack");

    val line get() = CdpJ1939Route.CAN_3_11_250

    companion object {
        fun offer(v:MiniSelectedRead):MiniDocumentedRoute? {
            if(v.system!=null)return null
            return when(v.make){
                "Volvo" -> when(v.model){
                    "VN","VNL","VNM","VHD","VAH","VNX","VNR" ->
                        VN4.takeIf { v.year in 2013..2020 }
                    "VNR Electric" -> ELECTRIC.takeIf { v.year==2023 }
                    else -> null
                }
                "Mack" -> MACK5.takeIf { v.model in setOf("Anthem","Granite") && v.year in 2021..2024 }
                else -> null
            }
        }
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
