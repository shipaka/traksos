package ru.traksos.minidiagnostic

// Presentation and reference lookup only. No transport fields or inferred routes.
internal class TruckReadChoice private constructor(val label:String, val references:List<String>) {
    companion object {
        val automatic = TruckReadChoice("Автопоиск J1939 без выбора модели", emptyList())
        val years = (2026 downTo 1990).toList()

        fun manual(truck:TruckCandidate?, model:String?, year:Int?):TruckReadChoice? {
            if (truck == null || model.isNullOrBlank() || model !in truck.families ||
                year == null || year !in years) return null
            val matches = KwpVehicleRouteReference.candidates(truck.maker,model,year)
                .sortedByDescending { it.sourceYear == year }
                .map { it.connector + " · источник " + it.sourceYear +
                    " · линий в справочнике " + KwpVehicleRouteReference.linesForYear(it,year).size }
                .distinct()
            return TruckReadChoice("Ручной выбор · ${truck.maker} · $model · $year",matches)
        }
    }
}
