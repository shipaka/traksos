package ru.traksos.minidiagnostic

/** Offline observations for display. Never feeds route selection. */
internal object MiniCanGuide {
    data class Entry(val make:String,val model:String,val years:String,val start:Int?,val end:Int?,
                     val point:String,val pair:String,val speed:String,val kind:String,val note:String,val sources:String,
                     val series:String,val variant:String,val purpose:String,val scope:String,
                     val transition:Int?,val connectionSpan:String,val standardSpeed:String) {
        val disputed get() = purpose=="Требует сверки" || kind in setOf("Неоднозначно","Нужна сверка","Слабый источник")
        val diagnostic get()=purpose=="Диагностические разъёмы" || kind=="Mini"
        val title get()=listOf(model,variant,years.takeUnless{it=="—"} ?: "год неизвестен")
            .filter{it.isNotBlank()}.distinct().joinToString(" · ")
        fun description()=listOfNotNull(
            purpose.takeIf{it.isNotBlank()},
            connectionSpan.takeIf{it.isNotBlank()}?.let{"Общее подключение "+it},
            point, if(pair=="—")null else "Пара "+pair,
            if(speed=="—")"Скорость неизвестна" else speed+" кбит/с",
            standardSpeed.takeIf{it.isNotBlank()}?.let{"Стандарт FMS · "+it+" кбит/с. Скорость машины требует сверки."},
            note.takeIf{it.isNotBlank()},
            kind+" · "+sources.split(" ").map{it.substringAfter("://").substringBefore("/")}.distinct().joinToString()
        ).joinToString("\n")
    }

    fun parse(lines:Sequence<String>)=lines.drop(1).map { line ->
        val c=line.split('\t')
        require(c.size==19)
        fun year(i:Int)=c[i].takeIf{it.isNotEmpty()}?.toInt()
        Entry(c[0],c[1],c[2],year(3),year(4),c[5],c[6],c[7],c[8],c[10],c[11],
            c[12],c[13],c[14],c[15],year(16),c[17],c[18])
    }.toList()

    enum class Section(val title:String){
        YEAR("Модель и год"),
        CHECK("Требуется сверка"),
        CHANGE("Переходный год · проверьте дату выпуска и завод"),
        SERIES("Исполнения этой серии · сверьте индекс и комплектацию"),
        UNDATED("Год автомобиля не указан"),
        OTHER_YEAR("Другие годы этой модели"),
        OTHER_MODEL("Другие модели и общие сведения марки")
    }

    fun group(rows:List<Entry>,make:String,model:String,year:Int):Map<Section,List<Entry>> {
        val name=when(make to model){
            "ГАЗ" to "ГАЗель NN" -> "ГАЗель НН"
            "Mercedes-Benz" to "Actros MP2", "Mercedes-Benz" to "Actros 2" -> "Actros II"
            "Mercedes-Benz" to "Actros MP3", "Mercedes-Benz" to "Actros 3" -> "Actros III"
            "Mercedes-Benz" to "Actros MP4", "Mercedes-Benz" to "Actros 4" -> "Actros IV"
            "Mercedes-Benz" to "Actros MP5", "Mercedes-Benz" to "Actros 5" -> "Actros V"
            "Isuzu" to "F series" -> "F-Series"
            "Isuzu" to "N series" -> "N-Series"
            "Isuzu" to "Nqr" -> "NQR"
            "Isuzu" to "Npr" -> "NPR"
            "Mitsubishi Fuso" to "Ecanter" -> "eCanter"
            "International" to "Prostar" -> "ProStar"
            else -> model
        }
        return rows.filter{it.make==make}.groupBy {
            when {
                it.scope=="group" || (it.model!=name && it.series!=name) -> Section.OTHER_MODEL
                year < (it.start ?: Int.MIN_VALUE) || year > (it.end ?: Int.MAX_VALUE) -> Section.OTHER_YEAR
                it.model!=name -> Section.SERIES
                it.transition==year -> Section.CHANGE
                it.start==null && it.end==null -> Section.UNDATED
                it.disputed -> Section.CHECK
                else -> Section.YEAR
            }
        }
    }
}
