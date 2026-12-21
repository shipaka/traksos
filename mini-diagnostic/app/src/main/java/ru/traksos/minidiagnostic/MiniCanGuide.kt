package ru.traksos.minidiagnostic

/** Offline observations for display. Never feeds route selection. */
internal object MiniCanGuide {
    data class Entry(val make:String,val model:String,val years:String,val start:Int?,val end:Int?,
                     val point:String,val pair:String,val speed:String,val kind:String,val note:String,val sources:String) {
        val disputed get() = kind in setOf("Неоднозначно","Нужна сверка","Слабый источник")
        fun description()=listOfNotNull(
            point, if(pair=="—")null else "Пара "+pair,
            if(speed=="—")"Скорость неизвестна" else speed+" кбит/с",
            note.takeIf{it.isNotBlank()},
            kind+" · "+sources.split(" ").map{it.substringAfter("://").substringBefore("/")}.distinct().joinToString()
        ).joinToString("\n")
    }

    fun parse(lines:Sequence<String>)=lines.drop(1).map { line ->
        val c=line.split('\t')
        require(c.size==12)
        fun year(i:Int)=c[i].takeIf{it.isNotEmpty()}?.toInt()
        Entry(c[0],c[1],c[2],year(3),year(4),c[5],c[6],c[7],c[8],c[10],c[11])
    }.toList()

    enum class Section(val title:String){
        YEAR("Модель и год"),
        CHECK("Требуется сверка"),
        UNDATED("Год автомобиля не указан"),
        OTHER_YEAR("Другие годы этой модели"),
        OTHER_MODEL("Другие модели и общие сведения марки")
    }

    fun group(rows:List<Entry>,make:String,model:String,year:Int):Map<Section,List<Entry>> {
        val name=when(make to model){
            "ГАЗ" to "ГАЗель NN" -> "ГАЗель НН"
            "Mercedes-Benz" to "Actros MP3", "Mercedes-Benz" to "Actros 3" -> "Actros III"
            "Mercedes-Benz" to "Actros 4" -> "Actros IV"
            "Mercedes-Benz" to "Actros 5" -> "Actros V"
            "Isuzu" to "F series" -> "F-Series"
            "Isuzu" to "N series" -> "N-Series"
            else -> model
        }
        return rows.filter{it.make==make}.groupBy {
            when {
                it.model!=name -> Section.OTHER_MODEL
                it.start==null && it.end==null -> Section.UNDATED
                year < (it.start ?: Int.MIN_VALUE) || year > (it.end ?: Int.MAX_VALUE) -> Section.OTHER_YEAR
                it.disputed -> Section.CHECK
                else -> Section.YEAR
            }
        }
    }
}
