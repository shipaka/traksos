package ru.traksos.minidiagnostic

// Selected independently phrased factual differences; not a new firmware profile.
internal object KamazM240SourceComparison {
    const val SOURCE = "https://abit.spb.ru/files/upload/akmlite/docs/M240%20-%20Error%20codes%20ABIT.24004.000.KH.pdf"
    data class Fact(val spn:Int,val fmi:Int,val pCodes:String,val meaning:String,val page:Int,val row:String)
    val facts = listOf(
        Fact(91,5,"P0120-08","Сбой первой дорожки акселератора",5,"165"),
        Fact(29,5,"P0220-08","Сбой второй дорожки акселератора",5,"166"),
        Fact(639,19,"U0113-08","Нарушена связь с SCR",1,"32"),
        Fact(639,9,"P0863-08","Нарушена связь с контроллером трансмиссии",3,"87"),
        Fact(520225,12,"U0300-56 / U0300-57","Несогласованность ПО и калибровок",1,"5"),
        Fact(520223,12,"P0610-00","Ошибка сброса контроллера",1,"20"),
        Fact(523470,7,"P1010-75","Сбой аварийного клапана топливной рампы",1,"15"),
        Fact(110,16,"P0217-85","Перегрев охлаждающей жидкости",1,"31"),
        Fact(3218,19,"U029D-08","Отсутствует обмен с первым датчиком NOx",5,"150"),
        Fact(3228,19,"U029E-08","Отсутствует обмен со вторым датчиком NOx",5,"153"),
        Fact(84,5,"P0501-31 / P0500-13","Сбой сигнала скорости автомобиля; две записи с одной парой",1,"25")
    )
    private val olderRelated = setOf(520225 to 11, 520223 to 11, 523470 to 11, 110 to 18, 84 to 11)
    private val contradictory = setOf(91 to 5,29 to 5,639 to 19)
    fun format(spn:Int,fmi:Int):String? {
        val key=spn to fmi
        val fact=facts.singleOrNull { it.spn==spn && it.fmi==fmi }
        if(fact==null && key !in olderRelated) return null
        val old=KamazM240Reference.lookup(spn,fmi)
        return buildString {
            append(if(key in contradictory) "Неоднозначная расшифровка: источники расходятся." else "Сопоставление М240: редакция ЭБУ не подтверждена.")
            append("\nНе выбирайте диагноз по одной паре; сверьте маркировку ЭБУ, версию ПО и полный исходный P-код.")
            old?.let{append("\nAEC 07.05.119 (11.04.2018): "+it.pCode+" — "+it.label+"; стр. "+it.page+". "+KamazM240Reference.SOURCE)}
            fact?.let{
                append("\nАБИТ M240 KH, редакция не установлена: "+it.pCodes+" — "+it.meaning+"; стр. "+it.page+", строка "+it.row+". "+SOURCE+"#page="+it.page)
                if(key==(520225 to 12)) append("\nПовтор той же пары с U0300-57: "+SOURCE+"#page=5, строка 158.")
                if(key==(84 to 5)) append("\nВторая запись: "+SOURCE+"#page=6, строка 190.")
            }
            if(fact==null) append("\nВ выборке KH эта пара не подтверждена; другая запись с тем же SPN не заменяет исходный FMI.")
            else if(old==null) append("\nВ выборке AEC 07.05.119 точная пара не найдена; соответствие KH справочное.")
        }
    }
    fun hasConflict(spn:Int,fmi:Int):Boolean = (spn to fmi) in contradictory
}
