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

    fun rows():List<TruckReferenceExportRow> = buildList {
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
    }.sortedWith(compareBy({it.family},{it.format},{it.code})).also { rows ->
        require(rows.distinctBy{Triple(it.family,it.format,it.code)}.size==rows.size)
    }
}
