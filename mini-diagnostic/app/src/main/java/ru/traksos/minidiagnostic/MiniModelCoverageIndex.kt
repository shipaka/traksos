package ru.traksos.minidiagnostic

// Strict named-model linkage only. Unindexed means not assigned by this index,
// not that the whole shared technical library is empty.
internal data class MiniModelCoverage(
    val maker:String,val model:String,val named:List<TruckFamilyReference>,
    val manufacturerOnly:Int,val kamazNamed:List<String>,val scopedCodeObservations:Int
){
    val blockNames:Int get()=named.count{it.type==TruckReferenceType.CONTROL_UNIT_NAME}+kamazNamed.size
    val powertrainNames:Int get()=named.count{it.type==TruckReferenceType.POWERTRAIN_FAMILY}
    val hasLinkedEvidence get()=named.isNotEmpty()||kamazNamed.isNotEmpty()||scopedCodeObservations>0
    // Exact year/ECU/PID, connector pinout and physical session are not inferred.
    val liveVerified get()=false
}
internal object MiniModelCoverageIndex {
    fun forTruck(maker:String,model:String):MiniModelCoverage {
        val records=TruckFamilyReferenceCatalog.entries
        val prefix=when {
            maker=="DAF" && model in listOf("XF 105","XF105") -> "DAF_XF105_AUTOCOM_"
            maker=="Renault Trucks" && model=="Premium" -> "RENAULT_PREMIUM_"
            else -> null
        }
        val observations=if(prefix==null)0 else TruckBulletinCatalog.entries.count{
            it.family.name.startsWith(prefix) && (prefix!="RENAULT_PREMIUM_" || it.family.name.endsWith("_OBS"))
        }
        return MiniModelCoverage(maker,model,
            records.filter{it.maker==maker && model in it.families},
            records.count{it.maker==maker && it.families.isEmpty()},
            if(maker=="КамАЗ")KamazModelReference.documentedModelCandidates(model) else emptyList(),
            observations)
    }
    fun allTrucks()=TruckCatalog.candidates.flatMap{m->m.families.map{forTruck(m.maker,it)}}
}
