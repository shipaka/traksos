package ru.traksos.minidiagnostic

// Presentation and reference lookup only. No transport fields or inferred routes.
internal class TruckReadChoice private constructor(val label:String, val references:List<String>,
    val limitation:String? = null) {
    companion object {
        val automatic = TruckReadChoice("Автопоиск J1939 без выбора модели", emptyList())
        val years = (2026 downTo 1990).toList()

        fun manual(truck:TruckCandidate?, model:String?, year:Int?):TruckReadChoice? {
            if (truck == null || model.isNullOrBlank() || model !in truck.families ||
                year == null || year !in years) return null
            // Normalize only the reference lookup. Keep the vehicle identity and exact family.
            val referenceMake = when (truck.maker) {
                "IVECO" -> "Iveco"
                "Renault Trucks" -> "Renault"
                else -> truck.maker
            }
            val matches = KwpVehicleRouteReference.candidates(referenceMake,model,year)
                .sortedByDescending { it.sourceYear == year }
                .map { it.connector + " · источник " + it.sourceYear +
                    " · линий в справочнике " + KwpVehicleRouteReference.linesForYear(it,year).size +
                    when (it.level) {
                        KwpVehicleRouteReference.SourceLevel.SECONDARY_UNCONFIRMED -> " · источник не подтверждён"
                        KwpVehicleRouteReference.SourceLevel.SECONDARY_CONFLICTING -> " · источники расходятся"
                        else -> ""
                    } }
                .distinct()
            val limitation = if (referenceMake == "Iveco" && model == "Eurocargo" && year == 2008)
                "Для Eurocargo 12–18 т есть только фрагмент схемы панели приборов (603.93.853, с. 142). " +
                    "По нему нельзя выбрать разъём и контакты для диагностики."
            else null
            return TruckReadChoice("Ручной выбор · ${truck.maker} · $model · $year",matches,limitation)
        }
    }
}
