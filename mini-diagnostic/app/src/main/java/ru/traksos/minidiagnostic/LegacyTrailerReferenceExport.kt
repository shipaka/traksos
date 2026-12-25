package ru.traksos.minidiagnostic

// Existing manual reference tables: no synthetic code pairs, no live ECU claims.
object LegacyTrailerReferenceExport {
    private val sourcePattern=Regex("https://[^\\s]+")
    private fun lookupRows(edition:DisplayReferenceEdition,keys:Collection<String>):List<TruckReferenceExportRow> =
        keys.distinct().sorted().map { key ->
            require(key.isNotBlank() && key==key.trim() && key.length<=64 && key.none{it.isISOControl()})
            val hit=checkNotNull(DisplayReferenceLookup.find(edition,key)) { edition.name+" "+key }
            val source=checkNotNull(hit.source)
            val primary=checkNotNull(sourcePattern.find(source)?.value)
            TruckReferenceExportRow("trailer:"+edition.name,
                if(hit.exactPair) "display_reference" else "display_reference_partial",
                key,listOfNotNull(hit.component,hit.condition).joinToString(" — "),primary,
                edition.title+". Ручной справочник конкретной редакции; не сырые DTC и не подтверждение исправности. "+
                    (if(hit.exactPair) "Справочное обозначение; возможны экранные псевдонимы." else "Ограниченная или предварительная расшифровка; точная причина не установлена.")+
                    " Источник и контекст: "+source)
        }

    private fun field(edition:DisplayReferenceEdition,format:String,code:String,label:String,source:String):TruckReferenceExportRow {
        require(code.isNotBlank() && code==code.trim() && code.length<=64 && code.none{it.isISOControl()})
        val primary=checkNotNull(sourcePattern.find(source)?.value)
        val meaning=if(format=="display_component_only") "Только компонент; вид неисправности не установлен."
            else "Только вид неисправности; компонент не установлен."
        return TruckReferenceExportRow("trailer:"+edition.name,format,code,label,primary,
            edition.title+". "+meaning+" Независимое поле дисплея; не полный DTC и не подтверждение исправности. Источник: "+source)
    }

    private fun fields(edition:DisplayReferenceEdition,components:Map<String,String>,types:Map<String,String>,source:String):List<TruckReferenceExportRow> =
        components.map { (code,label) -> field(edition,"display_component_only",code,label,source) }+
        types.map { (code,label) -> field(edition,"display_fault_type_only",code,label,source) }

    fun rows():List<TruckReferenceExportRow> = buildList {
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_ITCM_9A_US_2020,listOf("9A")))
        addAll(lookupRows(DisplayReferenceEdition.WABCO_IABS_4005004300_TABS0047,listOf("SPN 64 FMI 5")))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_GEN1_2005,HaldexEarlyReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_GEN2_INFO1,HaldexExpandedReference.gen2ExportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_GEN3_INFO1,LegacyDisplayReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_GEN3_DIAG,HaldexGen3DiagReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_UABS_INFO2,HaldexUabsReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_MODAL_MODULAR,HaldexModalReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.KNORR_TEBS4,KnorrTebs4Reference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.VIE_101,VieDisplayReference.entries(EcuFamily.VIE_TEBS).map{it.code}))
        addAll(lookupRows(DisplayReferenceEdition.SORL_ABS_TESTER_36302900020,SorlTrailerTesterReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.WABCO_E_OEM_EXACT,listOf("002/05","001/07")))
        addAll(lookupRows(DisplayReferenceEdition.WABCO_E_HUMBAUR,listOf("251/05")))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_EB4_DIAG_EXAMPLE,HaldexEb4DiagReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_SOFT_DOCKING_GEN3,HaldexAuxReference.softExportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_CAN_HUB,HaldexAuxReference.hubExportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.HALDEX_TPMS2,HaldexTpms2Reference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.KNORR_G2_TD2077,KnorrG2Td2077Reference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.KNORR_G2_EXAMPLE,KnorrG2ExampleReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.KNORR_G22_PRESSURE,KnorrG22PressureReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.WABCO_CD_BULLETIN,WabcoCdBulletinReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.WABCO_CAN_ROUTER,WabcoRouterReference.exportKeys()))
        addAll(lookupRows(DisplayReferenceEdition.WABCO_ELEX,WabcoElexReference.exportKeys()))
        for(edition in listOf(DisplayReferenceEdition.HALDEX_PLC_SELECT_2M_NA_2021,DisplayReferenceEdition.HALDEX_PLC_SELECT_PLUS_2M_AUX_NA_2021))
            addAll(lookupRows(edition,TrailerOptiTirePlcReference.keys(edition)))
        val opti=DisplayReferenceEdition.WABCO_OPTITIRE_SMARTBOARD_2020
        for(key in TrailerOptiTirePlcReference.keys(opti)) {
            val row=checkNotNull(DisplayReferenceLookup.find(opti,key))
            add(field(opti,"display_component_only",key,checkNotNull(row.component),checkNotNull(row.source)))
        }
        for((edition,family) in listOf(
            DisplayReferenceEdition.WABCO_D to EcuFamily.WABCO_TEBS_D,
            DisplayReferenceEdition.WABCO_E to EcuFamily.WABCO_TEBS_E)) {
            for(component in SmartBoardReference.entries(family))
                add(field(edition,"display_component_only",component.code,component.titleRu,component.source))
            for(type in SmartBoardReference.exportTypes())
                add(field(edition,"display_fault_type_only",type.code,type.titleRu,type.source))
        }
        for((edition,d) in listOf(DisplayReferenceEdition.WABCO_D_SYSTEM to true,DisplayReferenceEdition.WABCO_E_SYSTEM to false))
            addAll(fields(edition,SmartBoardSystemReference.exportComponents(d),SmartBoardSystemReference.exportTypes(d),SmartBoardSystemReference.SYSTEM_SOURCE))
        for(edition in listOf(DisplayReferenceEdition.WABCO_VCS2_READER,DisplayReferenceEdition.WABCO_D_READER,DisplayReferenceEdition.WABCO_E_READER))
            addAll(fields(edition,WabcoCodeReaderReference.exportComponents(edition).mapKeys{it.key.toString()},
                WabcoCodeReaderReference.exportTypes(edition).mapIndexed{index,label -> index.toString() to label}.toMap(),WabcoCodeReaderReference.SOURCE))
        addAll(fields(DisplayReferenceEdition.WABCO_COMPACT_TESTER,WabcoCompactReference.exportPaths().mapKeys{it.key.toString()},
            WabcoCompactReference.exportTypes().mapKeys{it.key.toString()},WabcoCompactReference.SOURCE))
    }.sortedWith(compareBy({it.family},{it.format},{it.code})).also { rows ->
        require(rows.distinctBy{Triple(it.family,it.format,it.code)}.size==rows.size)
    }
}
