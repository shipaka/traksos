package ru.traksos.minidiagnostic

// Exact namespace, wire/display format and code; no fuzzy cross-ECU lookup.
internal data class MiniRepairKey(val family:String,val format:String,val code:String){
    companion object{
        val partial=setOf("spn_component_only","display_component_only","display_fault_type_only","display_reference_partial","observed_report_mid_code","observed_autocom_report_code")
        fun truck(f:TruckVendorFamily,spn:Int,fmi:Int,sid:Int?)=MiniRepairKey("vendor:"+f.name,"spn_fmi",
            "SPN $spn FMI $fmi"+(sid?.let{" SID $it"}?:""))
        fun bulletin(f:BulletinFamily,code:String):MiniRepairKey?{
            val format=TruckReferenceExport.bulletinFormat(f)
            if(format in partial||f==BulletinFamily.MAN_FFR_DISPLAY_TYPE)return null
            return MiniRepairKey("bulletin:"+f.name,format,code)
        }
        fun display(e:DisplayReferenceEdition,code:String):MiniRepairKey?{
            val k=code.trim()
            if(k.isBlank())return null
            val format=when(e){
                DisplayReferenceEdition.BENDIX_ADV_SINGLE,DisplayReferenceEdition.BENDIX_ADV_MC2 -> when{
                    k.startsWith("BLINK ")->"blink"
                    k.startsWith("SID ")->"sid_fmi"
                    k.startsWith("SPN ")->"spn_fmi"
                    k.startsWith("0x",ignoreCase=true)->"internal_hex"
                    else->return null
                }
                DisplayReferenceEdition.WEBASTO_AT2000STC_HEX->"internal_hex"
                DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_CAN->"heater_can_code"
                DisplayReferenceEdition.EBERSPACHER_AIRTRONIC2_LIN->"heater_lin_code"
                DisplayReferenceEdition.WEBASTO_AT2000STC_F,DisplayReferenceEdition.THERMO_KING_ALARMS_NA,
                DisplayReferenceEdition.CARRIER_ADVANCE_REV_D,DisplayReferenceEdition.CARRIER_APX_REV_D->"display_alarm"
                else->"display_reference"
            }
            val ns=if(format in setOf("heater_can_code","heater_lin_code","display_alarm")||e==DisplayReferenceEdition.WEBASTO_AT2000STC_HEX)"auxiliary:" else "trailer:"
            return MiniRepairKey(ns+e.name,format,k)
        }
        fun compare(a:MiniRepairKey,b:MiniRepairKey)=compareValuesBy(a,b,{it.family},{it.format},{it.code})
        fun forTarget(targetId:String,code:String,component:String,condition:String):MiniRepairKey?{
            val matches=ReferenceSelection.forTarget(targetId).filter{e->
                val row=DisplayReferenceLookup.find(e,code)
                row?.exactPair==true&&row.component==component&&row.condition==condition
            }
            return matches.singleOrNull()?.let{display(it,code)}
        }
    }
}
