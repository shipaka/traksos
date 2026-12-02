package ru.traksos.minidiagnostic

import java.util.Locale

// A peer's manually correlated DID evidence, not an authenticated identity.
// Text matching never eliminates catalog candidates or enables a live profile.
internal enum class MiniIdentityEvidenceState { INCOMPLETE, INCONSISTENT, NO_CATALOG, CATALOG_CANDIDATES }
internal data class MiniIdentityPeerAssessment(val state:MiniIdentityEvidenceState,
    val missing:List<String>,val supplierText:String?,val supplierComparison:SupplierComparison,
    val candidates:MiniIdentityCandidatesResult) {
    enum class SupplierComparison { NOT_COMPARABLE, TEXT_MATCH, NO_EXACT_TEXT_MATCH }
    fun reportLines():List<String> = buildList {
        if(state==MiniIdentityEvidenceState.INCONSISTENT){
            add("Сопоставление каталога отключено: конфликт, пропуск или нарушение последовательности.")
            return@buildList
        }
        if(missing.isNotEmpty())add("Недостающие поля идентификации: "+missing.joinToString(", "))
        else add("Получены поля артикула, поставщика, HW и SW; электронная идентификация не подтверждена.")
        supplierText?.let{add("Заявленное текстовое поле поставщика F18A: "+it)}
        when(supplierComparison){
            SupplierComparison.TEXT_MATCH->add("Текст поставщика совпадает с одним из каталожных наименований; остальные кандидаты сохранены.")
            SupplierComparison.NO_EXACT_TEXT_MATCH->add("Нет буквального совпадения текста поставщика с каталожными наименованиями; это не доказывает конфликт производителей.")
            SupplierComparison.NOT_COMPARABLE->Unit
        }
        if(state==MiniIdentityEvidenceState.NO_CATALOG)add("Нет каталожного совпадения по артикулу; требуется исследование блока.")
    }
}
internal object MiniIdentityPeerAssessments {
    private val none=MiniIdentityCandidatesResult(emptyList(),emptyList())
    fun assess(kind:VehicleKind,values:Map<IdentityDid,String>,consistent:Boolean):MiniIdentityPeerAssessment{
        val notComparable=MiniIdentityPeerAssessment.SupplierComparison.NOT_COMPARABLE
        if(!consistent)return MiniIdentityPeerAssessment(MiniIdentityEvidenceState.INCONSISTENT,emptyList(),null,notComparable,none)
        // Do not guess encodings, strip padding or interpret numeric supplier IDs.
        val valid=values.filterValues{it.length in 2..512&&it.length%2==0&&it.matches(Regex("[0-9A-F]+"))}
        val missing=buildList{
            if(IdentityDid.PART !in valid)add("F187")
            if(IdentityDid.SUPPLIER !in valid)add("F18A")
            if(IdentityDid.HW !in valid&&IdentityDid.SUPPLIER_HW !in valid)add("HW (F191/F192)")
            if(IdentityDid.SW !in valid&&IdentityDid.SUPPLIER_SW_VERSION !in valid)add("SW (F189/F195)")
        }
        val candidates=valid[IdentityDid.PART]?.let{MiniIdentityCandidates.fromDid(kind,it)}?:none
        val supplier=valid[IdentityDid.SUPPLIER]?.let(OfflineIdentityReview::printableAscii)
            ?.takeIf{it.length in 2..64&&it==it.trim()&&it.any{c->c in 'A'..'Z'||c in 'a'..'z'}}
        val names=(candidates.exactParts.map{it.maker}+candidates.families.map{it.maker})
            .flatMap{listOf(it)+it.split(" / ")}.map{it.uppercase(Locale.ROOT)}.toSet()
        val comparison=when{
            supplier==null||names.isEmpty()->notComparable
            supplier.uppercase(Locale.ROOT) in names->MiniIdentityPeerAssessment.SupplierComparison.TEXT_MATCH
            else->MiniIdentityPeerAssessment.SupplierComparison.NO_EXACT_TEXT_MATCH
        }
        val state=when{
            IdentityDid.PART !in valid->MiniIdentityEvidenceState.INCOMPLETE
            names.isEmpty()->MiniIdentityEvidenceState.NO_CATALOG
            else->MiniIdentityEvidenceState.CATALOG_CANDIDATES
        }
        return MiniIdentityPeerAssessment(state,missing,supplier,comparison,candidates)
    }
}
