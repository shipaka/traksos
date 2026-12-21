package ru.traksos.minidiagnostic

/** One operator-confirmed read. The vehicle year, colour alone and guide TSV
 * never select a bus. No cable or approval is stored in MiniScanState. */
internal class MiniInternationalRead private constructor(
    val vehicle:MiniSelectedRead, val feature:String
){
    private var pending=true

    fun consume(current:MiniSelectedRead?,ready:Boolean,vehicleVerified:Boolean,
                cableVerified:Boolean,configured:Boolean):MiniAutoRead.Network? {
        if(!pending)return null
        pending=false
        if(!ready || current!=vehicle || configured || !vehicleVerified || !cableVerified)return null
        // Only a verified two-channel passive lead with exactly this mapping.
        // Green Deutsch C/D -> 6/14 and H/J -> 3/11 on the CDP+ side.
        return MiniAutoRead.resolve(vehicle,null,listOf(
            CdpJ1939Route.CAN_6_14_500,CdpJ1939Route.CAN_3_11_250
        )) as? MiniAutoRead.Network
    }

    fun events()=listOf("INTL_FEATURE_"+feature,"INTL_GREEN_9_VERIFIED","INTL_CD_614_HJ_311_VERIFIED")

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
