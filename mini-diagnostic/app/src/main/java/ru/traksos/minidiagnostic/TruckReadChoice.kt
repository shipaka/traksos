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
            val limitation = connectionNote(referenceMake, model, year)
            return TruckReadChoice("Ручной выбор · ${truck.maker} · $model · $year",matches,limitation)
        }

        private fun connectionNote(make: String, model: String, year: Int): String? = when {
            make == "Iveco" && model == "Eurocargo" && year == 2008 ->
                "Eurocargo MY2008 · CAN автомобиля (VDB) и двигателя (EDB) — 250 кбит/с по схеме Iveco. " +
                "На схеме отдельные диагностический разъём и EOBD. Для версии 12–18 т схема панели " +
                "указывает одну диагностическую линию. Полную распиновку установленной колодки " +
                "и тип диагностического обмена нужно сверить по исполнению."
            make == "DAF" && model in setOf("LF", "CF65", "CF75", "CF85", "XF") && year == 2009 ->
                "Для колодки DAF A100 по руководству 200919: D-CAN H на 6, L на 14. " +
                "Скорость этой диагностической линии и доступность чтения J1939 через A100 требуют подтверждения."
            make == "МАЗ" && model in setOf("5440", "6430", "5340", "6312") ->
                "Сверьте установленную колодку МАЗ. Для 16-контактной J1962 справочник указывает CAN H/L 6/14, " +
                "для круглой 9-контактной — C/D. Скорость, применимость к этой комплектации и ответ ЭБУ требуют проверки."
            else -> null
        }
    }
}
