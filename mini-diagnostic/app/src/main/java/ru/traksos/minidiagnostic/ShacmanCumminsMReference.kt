package ru.traksos.minidiagnostic

// Manufacturer's named applications are catalogue evidence, not actual ECU fitment.
internal object ShacmanCumminsMReference {
    const val SOURCE="https://www.shacman.com/product/cummins-m/cummins-m/"
    const val SCOPE="Семейство Cummins M из каталога SHACMAN. Характеристики семейства, не диагностические пороги. Сверить точный двигатель, CPL и ЭБУ; запуск чтения не разрешается этой записью."
    data class Engine(val id:String,val models:Set<String>,val facts:List<Pair<String,String>>)
    val entries=listOf(
        Engine("M10",setOf("H3000","H3000S","X3000","X5000"),listOf(
            "Рабочий объём" to "9,9 л",
            "Диапазон мощности" to "360–460 л.с.",
            "Максимальный момент" to "2200 Н·м",
            "Номинальная частота" to "1900 об/мин",
            "Экологические исполнения" to "Euro III / V")),
        Engine("M13",setOf("F3000","H6000","X3000","X5000","X5000S","X6000"),listOf(
            "Рабочий объём" to "12,5 л",
            "Диапазон мощности" to "460–560 л.с.",
            "Максимальный момент" to "2600 Н·м",
            "Номинальная частота" to "1800 об/мин",
            "Экологические исполнения" to "Euro III / V"))
    )
    fun candidates(maker:String?,model:String?):List<Engine> =
        if(!maker.equals("Shacman",ignoreCase=true)||model==null)emptyList()
        else entries.filter{e->e.models.any{it.equals(model,ignoreCase=true)}}
}
