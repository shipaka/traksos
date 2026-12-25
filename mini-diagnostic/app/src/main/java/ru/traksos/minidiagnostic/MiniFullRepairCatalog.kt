package ru.traksos.minidiagnostic

// Public application entry points for the complete available manual catalog.
// Keep precise numeric lookup independent of broad orientation and preserve gaps.
internal object MiniFullRepairCatalog {
    fun truck(family:TruckVendorFamily,spn:Int,fmi:Int,sid:Int?=null):MiniRepairReference? {
        val row=TruckVendorDtcCatalog.lookup(family,spn,fmi,sid)?:return null
        return MiniRepairCatalog.truck(family,spn,fmi,sid)
            ?:MiniChassisRepair.lookup(row)
            ?:MiniRepairOrientation.reference(family.title+". "+family.scope,
                row.description.substringBefore(":"),row.description,family.source)
    }
    fun display(edition:DisplayReferenceEdition,code:String):MiniRepairReference? {
        val row=DisplayReferenceLookup.find(edition,code.trim())?.takeIf{it.exactPair}?:return null
        MiniHaldexEb4Repair.lookup(edition,code)?.let{return it}
        MiniHaldexModalRepair.lookup(edition,code)?.let{return it}
        MiniKnorrTebs4Repair.lookup(edition,code)?.let{return it}
        MiniKnorrG2Repair.lookup(edition,code)?.let{return it}
        MiniWabcoAuxRepair.lookup(edition,code)?.let{return it}
        return MiniRepairCatalog.display(edition,code)
            ?:MiniHaldexGen1Repair.lookup(edition,code)
            ?:if(edition==DisplayReferenceEdition.HALDEX_GEN2_INFO1)MiniHaldexGen2Repair.find(code.trim(),row)
            else MiniRepairOrientation.reference(edition.title,row.component,row.condition,row.source)
    }
    fun bulletin(family:BulletinFamily,code:String):MiniRepairReference? {
        if(TruckReferenceExport.bulletinFormat(family)=="observed_autocom_report_code" || VolvoD16RegionalReference.isObservation(family))return null
        val row=TruckBulletinCatalog.lookup(family,code)?:return null
        MiniCommercialEngineBulletinFacts.reference(row)?.let{return it}
        MiniAllisonRepair.lookup(row)?.let{return it}
        IvecoWorkshopR8.repair(family,row.code)?.let{return it}
        IvecoWorkshopR7.repair(family,row.code)?.let{return it}
        IvecoWorkshopR6.repair(family,row.code)?.let{return it}
        IvecoWorkshopR5.repair(family,row.code)?.let{return it}
        IvecoWorkshopR4.repair(family,row.code)?.let{return it}
        IvecoWorkshopR3.repair(family,row.code)?.let{return it}
        IvecoWorkshopR2.repair(family,row.code)?.let{return it}
        if(family.name.startsWith("SCANIA_"))return ScaniaRepairCards.forCode(family,row.code)
        if(family.name.startsWith("VOLVO_")){
            val card=VolvoD16RegionalReference.lookup(row) ?: VolvoVectroReference.lookup(row) ?: VolvoD6bReference.lookup(row) ?: VolvoFuelEmsReference.lookup(row) ?: VolvoIShiftServiceReference.lookup(row) ?: VolvoIShift2012Reference.lookup(row) ?: VolvoModernReference.lookup(row) ?: VolvoAuxiliaryReference.lookup(row) ?: VolvoCabRetarderReference.lookup(row) ?: VolvoEcsLightingReference.lookup(row) ?: VolvoMid136Reference.lookup(row) ?: Volvo2008EngineReference.lookup(row) ?: VolvoLegacyEngineReference.lookup(row) ?: VolvoServiceRepair.lookup(row) ?: MiniRepairOrientation.reference(family.title+". "+family.scope,
                row.description.substringBefore(":"),row.description,row.source)
            return VolvoSafetyReferenceAudit.protect(family,card)
        }
        MercedesRemainingWisReference.repair(row)?.let { return it }
        MercedesPsmAuditReference.repair(row)?.let { return it }
        MercedesBsNrAuditReference.repair(row)?.let { return it }
        MercedesMrFrAuditReference.frRepair(row)?.let { return MercedesEarlyCpcReference.supplement(row,MercedesFrTrainingReference.supplement(row,it)) }
        MercedesGsTeachReference.repair(row)?.let { return MercedesGsIi7155Reference.supplement(row,it) }
        MercedesPld1996Reference.repair(row)?.let { return MercedesMrD21Reference.supplement(row,it) }
        WabcoAbsCReference.repair(row)?.let { return it }
        MercedesOlderSystemsReference.repair(row)?.let { return MercedesHeaterWorkshopReference.supplement(row,it) }
        MercedesNetworkWisReference.repair(row)?.let { return it }
        MercedesChassisWisReference.repair(row)?.let { return it }
        MercedesSafetyServiceWisReference.repair(row)?.let { return it }
        MercedesCabWisReference.repair(row)?.let { return it }
        MercedesAuxWisReference.repair(row)?.let { return it }
        MercedesAcmEbsWisReference.repair(row)?.let { return it }
        MercedesEapuWisReference.repair(row)?.let { return it }
        MercedesWis2012Repair.reference(row)?.let { return MercedesEngineComponentReference.supplement(row,it) }
        MercedesLegacyRepair.reference(row)?.let { return MercedesMrD21Reference.supplement(row,MercedesHeavyPldReference.supplement(row,MercedesEngineComponentReference.supplement(row,it))) }
        return ShacmanWorkshopRepair.find(row) ?: MiniRepairOrientation.reference(family.title+". "+family.scope,
            row.description.substringBefore(":"),row.description,row.source)
    }
    // Explicit source edition only; never choose this from a four-digit code alone.
    fun mercedesGsIi(edition:String?,series:Int?,code:String):MiniRepairReference? {
        val e=MercedesGsIi7155Reference.select(edition,series,code)?:return null
        val row=TruckBulletinCode(BulletinFamily.MB_LEGACY_GS,e.code,e.meaning,MercedesGsIi7155Reference.source(e))
        val card=MiniRepairOrientation.reference("GS II AD00.19-N-9012GA · BM "+series,e.meaning.substringBefore(":"),e.meaning,row.source)
        return MercedesGsIi7155Reference.supplement(row,card)
    }
    // Explicit confirmed GE1 option and secondary source edition; never dispatch by code alone.
    fun mercedesAgsGe1(edition:String?,options:Set<String>,code:String):MiniRepairReference? =
        MercedesAgsGe1Reference.card(edition,options,code)
    fun mercedesAgsGe1Learning(edition:String?,options:Set<String>,message:String):MiniRepairReference? =
        MercedesAgsGe1Reference.learningCard(edition,options,message)
    // Symptom reference only. Generation and transmission must be explicitly confirmed.
    fun mercedesPowerShift12(series:Int?,gearbox:String?,options:Set<String>,symptomId:String):MiniRepairReference? =
        MercedesPowerShift12Reference.repair(series,gearbox,options,symptomId)
    // Explicit retarder or WSK edition; never collapse the leading Voith group.
    fun mercedesRetarderWsk(edition:String?,series:Int?,hardware:String?,code:String):MiniRepairReference? =
        MercedesRetarderWskReference.repair(edition,series,hardware,code)
    fun mercedesRetarderThermal(edition:String?,hardware:String?):MiniRepairReference? =
        MercedesRetarderWskReference.thermalCard(edition,hardware)
    // The supplier code format is intentionally independent of Mercedes ZHE.
    fun mercedesHeater(scope:MercedesHeaterWorkshopReference.Scope,code:String):MiniRepairReference? =
        MercedesHeaterWorkshopReference.card(scope,code)
    fun displayForTarget(targetId:String,code:String,component:String,condition:String):MiniRepairReference? {
        val matches=ReferenceSelection.forTarget(targetId).filter{edition->
            val row=DisplayReferenceLookup.find(edition,code)
            row?.exactPair==true&&row.component==component&&row.condition==condition
        }
        return matches.singleOrNull()?.let{display(it,code)}
    }
}
