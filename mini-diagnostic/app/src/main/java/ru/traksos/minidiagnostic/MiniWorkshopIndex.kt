package ru.traksos.minidiagnostic

// Search labels never replace catalogue keys or imply equipment compatibility.
internal fun miniMakeTerms(make:String):String = when(make){
    "Sinotruk" -> "Sinotruk Синотрак Синотрук Синатрак"
    "SITRAK" -> "SITRAK Ситрак SINOTRUK Синотрак Синотрук Синатрак"
    "HOWO" -> "HOWO Хово SINOTRUK Синотрак Синотрук Синатрак"
    "Hyundai" -> "Hyundai Хендай Хёндай Хундай Хендэ"
    "IVECO" -> "IVECO Ивеко Ивейко"
    "Isuzu" -> "Isuzu Исузу Исудзу"
    "Hino" -> "Hino Хино"
    "Mitsubishi Fuso" -> "Mitsubishi Fuso Митсубиси Фусо Фузо"
    "Scania" -> "Scania Скания"
    "Mercedes-Benz" -> "Mercedes-Benz Мерседес Бенц"
    "Shacman" -> "Shacman Шакман"
    "Volvo" -> "Volvo Вольво"
    "Renault Trucks" -> "Renault Trucks Рено"
    "MAN" -> "MAN МАН"
    "DAF" -> "DAF ДАФ"
    "FAW" -> "FAW ФАВ"
    "Foton" -> "Foton Фотон"
    "Dongfeng" -> "Dongfeng Донгфенг Донгфэн"
    else -> make
}

private fun compactModel(text:String)=text.filter{it.isLetterOrDigit()}.lowercase()
internal data class MiniTruckPick(val make:String,val model:String){
    val title="$make · $model"
    private val normalized=compactModel(model)
    private val terms=miniMakeTerms(make)+" "+model+" "+when{
        model.startsWith("Actros") -> "Актрос"
        model.startsWith("Daily") -> "Дейли Дэйли"
        model.startsWith("Porter") -> "Портер"
        model.startsWith("Eurocargo") -> "Еврокарго"
        else -> ""
    }
    fun matches(token:String):Boolean {
        if(terms.contains(token,true)) return true
        val key=compactModel(token)
        return key.isNotEmpty() && normalized.contains(key)
    }
    fun exact(query:String)=normalized==compactModel(query)
    companion object {
        val all by lazy { TruckCatalog.candidates.flatMap { c -> c.families.map{MiniTruckPick(c.maker,it)} } }
        val picker by lazy { MiniTruckPicker.candidates.flatMap { c -> c.families.map{MiniTruckPick(c.maker,it)} } }
    }
}

internal data class WorkshopLine(val number:Int,val text:String)
internal fun workshopLines(report:String):List<WorkshopLine> =
    report.lineSequence().mapIndexed { i,t -> WorkshopLine(i+1,t) }.toList()

internal fun workshopFilter(rows:List<WorkshopLine>, query:String):List<WorkshopLine> {
    if(query.isBlank())return rows
    val parts=query.trim().split(Regex("\\s+"))
    return rows.filter { row -> parts.all { row.text.contains(it,ignoreCase=true) } }
}
