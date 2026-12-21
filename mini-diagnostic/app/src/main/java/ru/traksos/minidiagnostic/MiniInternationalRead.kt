package ru.traksos.minidiagnostic

/** One operator-confirmed read. The vehicle year, colour alone and guide TSV
 * never select a bus. No cable or approval is stored in MiniScanState. */
internal class MiniInternationalRead private constructor(
    vehicle:MiniSelectedRead, val feature:String
):MiniNinePinRead(vehicle){
    override val vehicleCheck="В заводской комплектации указан код "+feature+" и на машине зелёный разъём на 9 контактов."
    override val cableCheck="Проверен совместимый с CDP+ пассивный переходник на две линии. По его схеме C/D идут на 6/14, H/J на 3/11 соответственно."
    override val refusal="INTL_NOT_CONFIRMED"
    override val routes=listOf(CdpJ1939Route.CAN_6_14_500,CdpJ1939Route.CAN_3_11_250)
    override fun events()=listOf("INTL_FEATURE_"+feature,"INTL_GREEN_9_VERIFIED","INTL_CD_614_HJ_311_VERIFIED")

    companion object {
        // Navistar IK0800351 p.2 and IK0800445 pp.3–5. See docs/international-read.md.
        fun offer(v:MiniSelectedRead,configured:Boolean):MiniInternationalRead? {
            if(configured || v.system!=null || v.make!="International" || v.addressedProfiles().isNotEmpty())return null
            val feature=when(v.model){
                "Prostar","WorkStar","DuraStar" -> "0508095"
                "HX","PayStar","9900" -> "0508096"
                "LT","RH","HV","MV" -> "0508097"
                else -> return null
            }
            return MiniInternationalRead(v,feature)
        }
    }
}
