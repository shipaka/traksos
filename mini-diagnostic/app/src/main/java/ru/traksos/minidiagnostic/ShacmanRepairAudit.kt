package ru.traksos.minidiagnostic

// Inventory, not a claim of OEM coverage. A conditional pin reference is not
// evidence of fitment and originalPageReviewed is never promoted by this audit.
internal object ShacmanRepairAudit {
    data class Coverage(val family:String,val total:Int,val cards:Int,val measurementCandidates:Int,
        val wiringCandidates:Int,val reviewed:Int)
    private val shared=setOf("WEICHAI_OH6_NBR_REFERENCE","WEICHAI_WISE11_NBR_REFERENCE","WEICHAI_WISE11_BOSCH_NBR_REFERENCE",
        "WEICHAI_EDC17","WEICHAI_WISE15C","WEICHAI_WISE10_EXTENDED","WEICHAI_WISE13A_EXTENDED",
        "YUCHAI_CE108_REFERENCE","YUCHAI_DELPHI_REFERENCE","YUCHAI_ECI_REFERENCE","FAST_AMT_EXTENDED")
    fun includes(family:String):Boolean {
        val name=family.removePrefix("bulletin:")
        return family.startsWith("bulletin:")&&(name.startsWith("SHACMAN_")||name in shared)
    }
    fun coverage(rows:List<TruckReferenceExportRow> = TechBaseReferenceSnapshot.rows()):List<Coverage> =
        rows.filter{includes(it.family)}.groupBy{it.family}.map{(family,entries)->
            val cards=entries.mapNotNull(MiniRepairSnapshotBridge::forRow)
            Coverage(family,entries.size,cards.size,cards.count{it.measurements.isNotEmpty()},
                cards.count{it.wiring!=null},cards.count{it.originalPageReviewed})
        }.sortedBy{it.family}
    fun notes(row:TruckReferenceExportRow,card:MiniRepairReference?):List<String> {
        if(!includes(row.family))return emptyList()
        return buildList{
            add("Справочный код: применимость к установленному ЭБУ требует подтверждения.")
            if(card==null){add("Ремонтная карточка отсутствует.");return@buildList}
            if(!card.originalPageReviewed)add("Описание неисправности не подтверждено просмотром оригинальной заводской страницы.")
            if(card.measurements.isEmpty())add("Заводские контрольные значения не установлены.")
            else add("Контрольные значения условны: применимость к конкретному агрегату нужно сверить.")
            if(card.wiring==null)add("Точная распиновка не установлена.")
            else add("Контакты приведены только для указанного исполнения; сверить маркировку и схему.")
        }
    }
    fun encode():ByteArray {
        val groups=coverage()
        return buildString{
            append("{\"schema\":1,\"publication\":\"research_only\",\"families\":[")
            groups.forEachIndexed{i,g->
                if(i>0)append(',')
                append("{\"family\":").append(TechBaseSnapshotJson.quote(g.family))
                append(",\"total\":").append(g.total).append(",\"cards\":").append(g.cards)
                append(",\"measurementCandidates\":").append(g.measurementCandidates)
                append(",\"wiringCandidates\":").append(g.wiringCandidates)
                append(",\"reviewed\":").append(g.reviewed).append('}')
            }
            append("]}\n")
        }.toByteArray(Charsets.UTF_8)
    }
}
