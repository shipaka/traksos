package ru.traksos.minidiagnostic

// Exact named model/family links only. A manual scoped to one ECU variant is
// a candidate, not an assignment to every vehicle carrying the model label.
internal data class MiniScopedCodeReference(
    val title:String,val scope:String,val count:Int,val observation:Boolean,val key:String
)
internal data class MiniModelCoverage(
    val maker:String,val model:String,val named:List<TruckFamilyReference>,
    val manufacturerOnly:Int,val kamazNamed:List<String>,val scopedCodes:List<MiniScopedCodeReference>
){
    val blockNames:Int get()=named.count{it.type==TruckReferenceType.CONTROL_UNIT_NAME}+kamazNamed.size
    val powertrainNames:Int get()=named.count{it.type==TruckReferenceType.POWERTRAIN_FAMILY}
    val scopedCodeObservations:Int get()=scopedCodes.filter{it.observation}.sumOf{it.count}
    val scopedManualCodes:Int get()=scopedCodes.filter{!it.observation}.sumOf{it.count}
    val hasLinkedEvidence get()=named.isNotEmpty()||kamazNamed.isNotEmpty()||scopedCodes.any{it.count>0}
    val liveVerified get()=false
}
internal object MiniModelCoverageIndex {
    private val byMaker by lazy { TruckFamilyReferenceCatalog.entries.groupBy{it.maker} }
    private val vendorCounts by lazy { TruckVendorDtcCatalog.entries.groupingBy{it.family}.eachCount() }
    private val bundledTrucks:List<MiniModelCoverage> by lazy {
        java.util.Collections.unmodifiableList(TruckCatalog.candidates.flatMap{m->m.families.map{forTruck(m.maker,it)}})
    }
    private fun bulletin(family:BulletinFamily,observation:Boolean=false):MiniScopedCodeReference =
        MiniScopedCodeReference(family.title,family.scope,TruckBulletinCatalog.count(family),observation,"bulletin:"+family.name)
    private fun vendor(family:TruckVendorFamily):MiniScopedCodeReference =
        MiniScopedCodeReference(family.title,family.scope,vendorCounts[family]?:0,false,"vendor:"+family.name)
    private fun codes(maker:String,model:String):List<MiniScopedCodeReference>{
        val rows=when {
            maker=="IVECO" && model=="Eurocargo Tector (EDC7 SW 3.3_1)" ->
                listOf(bulletin(BulletinFamily.IVECO_EUROCARGO_TECTOR_EDC7_SW33_1))
            maker=="IVECO" && model=="Stralis Multiplex 2008 (MS6.2 P142v63)" ->
                listOf(bulletin(BulletinFamily.IVECO_STRALIS_2008_MS62_P142V63))
            maker=="IVECO" && model in listOf("EuroStar LD Cursor","EuroTrakker MP Cursor","EuroTech MP/MH Cursor") ->
                listOf(bulletin(BulletinFamily.IVECO_EDC_BLINK_MS62_REFERENCE))
            maker=="Scania" && model=="4 series" ->
                listOf(bulletin(BulletinFamily.SCANIA_RET_4_BLINK))
            maker=="Scania" && model=="124" ->
                listOf(bulletin(BulletinFamily.SCANIA_EBS2_BLINK))
            maker=="Volvo" && model=="FH16" -> listOf(bulletin(BulletinFamily.VOLVO_D16A_EDC_SAMPLE))+BulletinFamily.entries.filter{VolvoD16RegionalReference.isObservation(it)}.map{bulletin(it,true)}
            maker=="Volvo" && model=="FH12" -> listOf(bulletin(BulletinFamily.VOLVO_D12A_BLINK_SECONDARY))
            maker=="Volvo" && model=="FL6" ->
                listOf(bulletin(BulletinFamily.VOLVO_FL6_D6B_FST23104),bulletin(BulletinFamily.VOLVO_D6B_FUEL_SECONDARY))
            maker=="Volvo" && model in listOf("FH","FH4") ->
                BulletinFamily.entries.filter{it.name.startsWith("VOLVO_FH4_2014_AUTOCOM_")}.map{bulletin(it,true)}
            maker=="DAF" && model in listOf("XF 105","XF105") ->
                BulletinFamily.entries.filter{it.name.startsWith("DAF_XF105_AUTOCOM_")}.map{bulletin(it,true)}
            maker=="Renault Trucks" && model=="Premium" ->
                BulletinFamily.entries.filter{it.name.startsWith("RENAULT_PREMIUM_")&&it.name.endsWith("_OBS")}.map{bulletin(it,true)}
            maker=="Mercedes-Benz" && model in listOf("Actros","Axor","Atego","Actros 1","Actros 2","Actros 3","Axor 1","Axor 2","Atego 1","Atego 2") ->
                BulletinFamily.entries.filter { it.name.startsWith("MB_LEGACY_") }.map { bulletin(it) } +
                    (if(model=="Actros") BulletinFamily.entries.filter { (it.name.startsWith("MB_MP4_") || it.name.startsWith("MB_WIS_") || it==BulletinFamily.MB_GSII_TEACH_930_934) }.map { bulletin(it) } else emptyList()) +
                    (if(model=="Atego 2") listOf(bulletin(BulletinFamily.MB_BS_ATEGO2_REFERENCE)) else emptyList())
            maker=="Mercedes-Benz" && model=="Actros 4" ->
                BulletinFamily.entries.filter { it.name.startsWith("MB_MP4_") || it.name.startsWith("MB_WIS_") }.map { bulletin(it) }
            maker=="Mercedes-Benz" && model in listOf("Arocs","Antos") ->
                BulletinFamily.entries.filter { it.name.startsWith("MB_WIS_") || (model=="Arocs" && it==BulletinFamily.MB_MP4_MCM) }.map { bulletin(it) }
            maker=="DAF" && model in listOf("CF65","CF75","CF85") ->
                listOf(bulletin(BulletinFamily.DAF_EBS2_DAVIE_XD))
            maker=="Mitsubishi Fuso" && model=="Canter" ->
                listOf(bulletin(BulletinFamily.FUSO_4M50_TWDE0926),bulletin(BulletinFamily.FUSO_4P10_2011_DISPLAY))
            maker=="Isuzu" && model=="N series" ->
                listOf(bulletin(BulletinFamily.ISUZU_N_4HK1_ECM_NA),bulletin(BulletinFamily.ISUZU_N_4HK1_DCU_NA),bulletin(BulletinFamily.ISUZU_N_4HK1_DENSO_2011))
            maker=="Volvo" && model=="VN" ->
                listOf(bulletin(BulletinFamily.VOLVO_VN_MID140_FSB381014))
            maker=="International" && model.equals("ProStar",ignoreCase=true) ->
                listOf(vendor(TruckVendorFamily.CUMMINS_ISX_PROSTAR_COOLANT),vendor(TruckVendorFamily.CUMMINS_ISX15_2013_ECM))
            maker=="International" && listOf("LoneStar","TranStar","9900i").any{it.equals(model,ignoreCase=true)} ->
                listOf(vendor(TruckVendorFamily.CUMMINS_ISX15_2013_ECM))
            else -> emptyList()
        }
        return rows.filter{it.count>0}
    }
    fun forTruck(maker:String,model:String):MiniModelCoverage {
        val records=byMaker[maker].orEmpty()
        val referenceModel=TruckFamilyReferenceCatalog.referenceModel(maker,model)
        return MiniModelCoverage(maker,model,
            records.filter{referenceModel in it.families},
            records.count{it.families.isEmpty()},
            if(maker=="КамАЗ")KamazModelReference.documentedModelCandidates(model) else emptyList(),
            codes(maker,model))
    }
    fun allTrucks():List<MiniModelCoverage> = bundledTrucks
}
