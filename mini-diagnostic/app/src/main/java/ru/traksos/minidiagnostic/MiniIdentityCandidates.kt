package ru.traksos.minidiagnostic

// Catalog evidence only. Keep exact part references separate from family/base-number hints.
// Do not use any candidate to select a live protocol, profile, or replacement part.
data class MiniIdentityFamilyHint(val targetId:String,val maker:String,val model:String,
    val variant:String,val source:String)

data class MiniIdentityCandidatesResult(val exactParts:List<EcuPartReference>,
    val families:List<MiniIdentityFamilyHint>) {
    fun reportLines():List<String> = buildList {
        if(exactParts.isEmpty() && families.isEmpty()) {
            add("Каталожный кандидат не найден; блок не идентифицирован.")
            return@buildList
        }
        if(families.size>1 || exactParts.size>1)
            add("Несколько каталожных кандидатов; производитель или поколение неоднозначны.")
        for(ref in exactParts) {
            add("Кандидат по ASCII-артикулу: "+ref.maker+" · "+ref.family+" · "+ref.part+" · "+ref.role.title+" · "+ref.evidence.title)
            add("Источник артикула: "+ref.source)
        }
        for(f in families) {
            add("Кандидат семейства: "+f.maker+" · "+f.model+" · "+f.variant)
            add("Источник семейства: "+f.source)
        }
        add("Каталожное совпадение не подтверждает электронную идентификацию, HW/SW или диагностический профиль.")
    }
}

object MiniIdentityCandidates {
    private fun families(input:String,ids:List<String>):List<MiniIdentityFamilyHint> {
        val matches=CatalogModuleParts.find(input)
        return ids.distinct().mapNotNull { id ->
            val t=CoverageRoadmap.byId(id) ?: return@mapNotNull null
            val row=matches.firstOrNull{it.targetId==id}
            MiniIdentityFamilyHint(id,t.maker,t.model,
                row?.variant ?: "Семейство по справочнику; комплектация не установлена",
                row?.source ?: t.evidence)
        }
    }
    fun manualTrailerFamilies(input:String)=families(input,CatalogModuleParts.targetIds(input))

    // No implicit trim, NUL stripping, transliteration or guessed encoding.
    // Knorr suffixes may suggest a base family; they are not validated part numbers.
    fun fromDid(kind:VehicleKind,hex:String):MiniIdentityCandidatesResult {
        val none=MiniIdentityCandidatesResult(emptyList(),emptyList())
        val ascii=OfflineIdentityReview.printableAscii(hex) ?: return none
        if(ascii.length !in 5..96 || ascii!=ascii.trim() ||
            !ascii.matches(Regex("[A-Z0-9]+(?:[ -][A-Z0-9]+)*")))return none
        val parts=MiniPartCatalog.asciiPartCandidate(kind,hex)
        val hints=if(kind==VehicleKind.TRAILER)
            families(ascii,CatalogModuleParts.partDidCandidates(ascii)) else emptyList()
        return MiniIdentityCandidatesResult(parts,hints)
    }
}
