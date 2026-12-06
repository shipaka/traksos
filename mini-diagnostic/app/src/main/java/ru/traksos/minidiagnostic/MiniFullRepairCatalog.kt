package ru.traksos.minidiagnostic

// Public application entry points for the complete available manual catalog.
// Keep precise numeric lookup independent of broad orientation and preserve gaps.
internal object MiniFullRepairCatalog {
    fun truck(family:TruckVendorFamily,spn:Int,fmi:Int,sid:Int?=null):MiniRepairReference? {
        val row=TruckVendorDtcCatalog.lookup(family,spn,fmi,sid)?:return null
        return MiniRepairCatalog.truck(family,spn,fmi,sid)
            ?:MiniRepairOrientation.reference(family.title+". "+family.scope,
                row.description.substringBefore(":"),row.description,family.source)
    }
    fun display(edition:DisplayReferenceEdition,code:String):MiniRepairReference? {
        val row=DisplayReferenceLookup.find(edition,code.trim())?.takeIf{it.exactPair}?:return null
        return MiniRepairCatalog.display(edition,code)
            ?:if(edition==DisplayReferenceEdition.HALDEX_GEN2_INFO1)MiniHaldexGen2Repair.find(code.trim(),row)
            else MiniRepairOrientation.reference(edition.title,row.component,row.condition,row.source)
    }
    fun bulletin(family:BulletinFamily,code:String):MiniRepairReference? {
        if(TruckReferenceExport.bulletinFormat(family)=="observed_autocom_report_code")return null
        val row=TruckBulletinCatalog.lookup(family,code)?:return null
        IvecoWorkshopR8.repair(family,row.code)?.let{return it}
        IvecoWorkshopR7.repair(family,row.code)?.let{return it}
        IvecoWorkshopR6.repair(family,row.code)?.let{return it}
        IvecoWorkshopR5.repair(family,row.code)?.let{return it}
        IvecoWorkshopR4.repair(family,row.code)?.let{return it}
        IvecoWorkshopR3.repair(family,row.code)?.let{return it}
        IvecoWorkshopR2.repair(family,row.code)?.let{return it}
        return MiniRepairOrientation.reference(family.title+". "+family.scope,
            row.description.substringBefore(":"),row.description,row.source)
    }
    fun displayForTarget(targetId:String,code:String,component:String,condition:String):MiniRepairReference? {
        val matches=ReferenceSelection.forTarget(targetId).filter{edition->
            val row=DisplayReferenceLookup.find(edition,code)
            row?.exactPair==true&&row.component==component&&row.condition==condition
        }
        return matches.singleOrNull()?.let{display(it,code)}
    }
}
