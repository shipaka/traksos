package ru.traksos.minidiagnostic

// Manual display references only. Never converts displayed labels to wire DTC,
// determines active/stored status, selects an ECU or publishes research events.
internal enum class DisplayBatchStatus { EXACT_REFERENCE, PARTIAL_FIELDS, NOT_FOUND }
internal enum class DisplayBatchSourceClass { PRELIMINARY, AUXILIARY, SCOPED_REFERENCE }
internal data class DisplayBatchRow(val code:String,val occurrences:Int,val status:DisplayBatchStatus,
    val lookup:DisplayLookup?)
internal data class DisplayBatchReport(val edition:DisplayReferenceEdition,val sourceClass:DisplayBatchSourceClass,
    val rows:List<DisplayBatchRow>,val outsideSelectedFamily:Boolean){
    val exact get()=rows.count{it.status==DisplayBatchStatus.EXACT_REFERENCE}
    val partial get()=rows.count{it.status==DisplayBatchStatus.PARTIAL_FIELDS}
    val unknown get()=rows.count{it.status==DisplayBatchStatus.NOT_FOUND}
}
internal object DisplayReferenceBatch {
    const val MAX_LINES=64
    const val MAX_INPUT=4160
    fun sourceClass(edition:DisplayReferenceEdition)=when(edition){
        DisplayReferenceEdition.KNORR_G2_TD2077,DisplayReferenceEdition.WABCO_CD_BULLETIN,
        DisplayReferenceEdition.HALDEX_TPMS2->DisplayBatchSourceClass.PRELIMINARY
        DisplayReferenceEdition.WABCO_CAN_ROUTER,DisplayReferenceEdition.WABCO_ELEX,DisplayReferenceEdition.WABCO_OPTITIRE_SMARTBOARD_2020,
        DisplayReferenceEdition.HALDEX_SOFT_DOCKING_GEN3,DisplayReferenceEdition.HALDEX_CAN_HUB,
        DisplayReferenceEdition.THERMO_KING_ALARMS_NA,DisplayReferenceEdition.CARRIER_ADVANCE_REV_D,DisplayReferenceEdition.CARRIER_APX_REV_D,
        DisplayReferenceEdition.WEBASTO_AT2000STC_F,
        DisplayReferenceEdition.WEBASTO_AT2000STC_HEX,
        DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_CAN,
        DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_LIN->DisplayBatchSourceClass.AUXILIARY
        else->DisplayBatchSourceClass.SCOPED_REFERENCE
    }
    fun review(edition:DisplayReferenceEdition,input:String,targetId:String?=null):DisplayBatchReport?{
        if(input.length>MAX_INPUT||input.any{it.isISOControl()&&it!='\n'&&it!='\r'})return null
        val lines=input.lineSequence().map{it.trim()}.filter{it.isNotEmpty()}.toList()
        if(lines.size !in 1..MAX_LINES||lines.any{it.length>64})return null
        // Preserve exact code spelling, punctuation, and leading zeroes.
        val counts=linkedMapOf<String,Int>()
        for(code in lines)counts[code]=(counts[code]?:0)+1
        val rows=counts.map{(code,count)->
            val result=DisplayReferenceLookup.find(edition,code)
            val state=when{
                result==null->DisplayBatchStatus.NOT_FOUND
                result.exactPair->DisplayBatchStatus.EXACT_REFERENCE
                else->DisplayBatchStatus.PARTIAL_FIELDS
            }
            DisplayBatchRow(code,count,state,result)
        }
        return DisplayBatchReport(edition,sourceClass(edition),rows,
            targetId!=null&&edition !in ReferenceSelection.forTarget(targetId))
    }
}
