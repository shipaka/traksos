package ru.traksos.minidiagnostic

/** Vehicle socket only. An unknown harness never inherits the adapter pin numbers. */
internal object MiniSocketPairs {
    fun pair(step:MiniDriverStep):String?=when(step){
        is MiniDriverStep.Engine -> "6/14"
        is MiniDriverStep.Network -> when(step.scope){
            "SHACMAN_X6" -> when(step.route){
                CdpJ1939Route.CAN_6_14_250 -> "2/10"
                CdpJ1939Route.CAN_3_11_500 -> "3/11"
                CdpJ1939Route.CAN_6_14_500 -> "6/14"
                else -> null
            }
            "SHACMAN_X3" -> "1/9"
            "SHACMAN_X5","YMZ530_DLC","YMZ651_DLC","FIRST_READ" -> "6/14"
            "DOCUMENTED_OFFER" -> "3/11"
            else -> null
        }
        else -> null
    }
    fun blocked(steps:List<MiniDriverStep>,missing:Set<String>)=
        steps.mapNotNull(::pair).any{it in missing}
}
