package ru.traksos.minidiagnostic

import java.util.Locale

// Manual reference only. Keep editions and namespaces separate; no inferred bus DTC.
object BendixAdvancedTrailerReference {
    const val SINGLE_SOURCE = "https://static.nhtsa.gov/odi/tsbs/2025/MC-11021806-0001.pdf"
    const val MULTI_SOURCE = "https://static.nhtsa.gov/odi/tsbs/2021/MC-10201880-0001.pdf"
    private const val SINGLE_SCOPE = "SD-13-47671, стр. 13–17, TABS-6 Advanced Single-Channel 2S/1M; не Standard/Premium и не MC."
    private const val MULTI_SCOPE = "SD-13-47672A, стр. 17–27, TABS-6 Advanced MC Gen2 4S/2M; ручной справочник раздела 22."
    private data class Entry(val blink:String,val description:String,val sid:List<String>,val spn:List<String>,val hex:List<String>)
    private val single = listOf(
        Entry("2/1","Датчик C: увеличенный зазор",listOf("1/0"),listOf("789/0"),listOf()),
        Entry("2/2","Датчик C: нарушение цепи",listOf("1/3","1/4"),listOf("789/3","789/4"),listOf()),
        Entry("2/3","Датчик C: некорректный сигнал в движении",listOf("1/8","1/1","1/2"),listOf("789/8","789/1","789/2"),listOf()),
        Entry("2/4","Датчик C: диаметр шины вне допуска",listOf("1/13"),listOf("789/13"),listOf()),
        Entry("3/1","Датчик D: увеличенный зазор",listOf("2/0"),listOf("790/0"),listOf()),
        Entry("3/2","Датчик D: нарушение цепи",listOf("2/3","2/4"),listOf("790/3","790/4"),listOf()),
        Entry("3/3","Датчик D: некорректный сигнал в движении",listOf("2/8","2/1","2/2"),listOf("790/8","790/1","790/2"),listOf()),
        Entry("3/4","Датчик D: диаметр шины вне допуска",listOf("2/13"),listOf("790/13"),listOf()),
        Entry("6/1","Высокое напряжение питания",listOf("251/3"),listOf("3597/3"),listOf()),
        Entry("6/2","Низкое напряжение питания",listOf("251/4"),listOf("3597/4"),listOf()),
        Entry("6/3","Сопротивление цепи питания выше допуска",listOf("251/13"),listOf("3597/13"),listOf()),
        Entry("7/1","Недостоверное давление P4",listOf("77/12"),listOf("1067/12"),listOf()),
        Entry("7/2","Недостоверное давление P42",listOf("69/12"),listOf("1059/12"),listOf()),
        Entry("7/3","Недостоверное давление P21",listOf("59/12"),listOf("1049/12"),listOf()),
        Entry("8/1","Неверное положение встроенного акселерометра",listOf("99/14"),listOf("1809/14"),listOf()),
        Entry("8/2","Сигнал встроенного акселерометра вне допуска",listOf("99/14"),listOf("1809/14"),listOf()),
        Entry("8/3","Смещение нуля встроенного акселерометра",listOf("99/2"),listOf("1809/2"),listOf()),
        Entry("8/4","Нет сигнала встроенного акселерометра",listOf("99/14"),listOf("1809/14"),listOf()),
        Entry("8/5","Нет сигнала внешнего акселерометра",listOf("99/14"),listOf("1809/14"),listOf()),
        Entry("9/1","Длительное торможение",listOf("57/7"),listOf("1047/7"),listOf()),
        Entry("9/2","Чрезмерное вмешательство ABS",listOf("57/7"),listOf("1047/7"),listOf()),
        Entry("9/3","Чрезмерное вмешательство TRSP",listOf("57/7"),listOf("1047/7"),listOf()),
        Entry("10/1","Внутренняя ошибка блока",listOf("254/12"),listOf("629/12"),listOf()),
        Entry("10/2","Ошибка конфигурации",listOf("254/13"),listOf("629/13"),listOf()),
        Entry("10/3","Ошибка EEPROM",listOf("254/13"),listOf("629/13"),listOf()),
        Entry("10/4","Блок не сконфигурирован",listOf("254/13"),listOf("629/13"),listOf()),
        Entry("10/5","Не завершена проверка при установке",listOf("254/14"),listOf("629/14"),listOf()),
        Entry("11/1","Цепь индикатора ABS (AUX7)",listOf("152/12"),listOf("612/12"),listOf()),
        Entry("11/2","Ошибка AUX1",listOf("152/12"),listOf("612/12"),listOf()),
        Entry("11/3","Ошибка AUX2",listOf("152/12"),listOf("612/12"),listOf()),
        Entry("11/4","Ошибка AUX4",listOf("152/12"),listOf("612/12"),listOf()),
        Entry("11/5","Ошибка AUX6",listOf("152/12"),listOf("612/12"),listOf()),
        Entry("11/9","Ошибка программы ADL",listOf("152/12"),listOf("612/12"),listOf()),
        Entry("11/11","Сообщение индикатора ADL",listOf("152/14"),listOf("612/12"),listOf()),
        Entry("12/1","Истёк сервисный интервал",listOf("153/0"),listOf("612/0"),listOf()),
        Entry("12/2","Нагрузка прицепа вне допуска",listOf("69/13"),listOf("1059/13"),listOf()),
        Entry("12/3","Предупреждение об износе накладок",listOf("70/1"),listOf("1060/1"),listOf()),
        Entry("12/8","Нет информационного модуля прицепа",listOf("254/11"),listOf("0/11"),listOf()),
        Entry("13/4","Ошибка механического датчика нагрузки",listOf("69/13"),listOf("0/13"),listOf())
    )
    private val multi = listOf(
        Entry("2/1","Датчик C: увеличенный зазор",listOf("1/0"),listOf(),listOf("0x002A00")),
        Entry("2/2","Датчик C: нарушение цепи",listOf("1/3","1/4"),listOf(),listOf("0x002400")),
        Entry("2/3","Датчик C: некорректный сигнал в движении",listOf("1/8","1/1","1/2"),listOf(),listOf("0x001800","0x001E00","0x003000")),
        Entry("2/4","Датчик C: диаметр шины вне допуска",listOf("1/13"),listOf(),listOf("0x003600")),
        Entry("3/1","Датчик D: увеличенный зазор",listOf("2/0"),listOf(),listOf("0x002B00")),
        Entry("3/2","Датчик D: нарушение цепи",listOf("2/3","2/4"),listOf(),listOf("0x002500")),
        Entry("3/3","Датчик D: некорректный сигнал в движении",listOf("2/8","2/1","2/2"),listOf(),listOf("0x001900","0x001F00","0x003100")),
        Entry("3/4","Датчик D: диаметр шины вне допуска",listOf("2/13"),listOf(),listOf("0x003700")),
        Entry("4/1","Датчик E: увеличенный зазор",listOf("3/0"),listOf(),listOf("0x002C00")),
        Entry("4/2","Датчик E: нарушение цепи",listOf("3/3","3/4"),listOf(),listOf("0x002600")),
        Entry("4/3","Датчик E: некорректный сигнал в движении",listOf("3/8","3/1","3/2"),listOf(),listOf("0x001A00","0x002000","0x003200")),
        Entry("4/4","Датчик E: диаметр шины вне допуска",listOf("3/13"),listOf(),listOf("0x003800")),
        Entry("5/1","Датчик F: увеличенный зазор",listOf("4/0"),listOf(),listOf("0x002D00")),
        Entry("5/2","Датчик F: нарушение цепи",listOf("4/3","4/4"),listOf(),listOf("0x002700")),
        Entry("5/3","Датчик F: некорректный сигнал в движении",listOf("4/8","4/1","4/2"),listOf(),listOf("0x001B00","0x002100","0x003300")),
        Entry("5/4","Датчик F: диаметр шины вне допуска",listOf("4/13"),listOf(),listOf("0x003900")),
        Entry("6/1","Высокое напряжение питания",listOf("251/3"),listOf(),listOf("0x011F00")),
        Entry("6/2","Низкое напряжение питания",listOf("251/4"),listOf(),listOf("0x012000")),
        Entry("6/3","Сопротивление цепи питания выше допуска",listOf("251/13"),listOf(),listOf("0x018500")),
        Entry("6/3","Электрическая неисправность питающего кабеля",listOf("251/13"),listOf(),listOf("0x000900")),
        Entry("7/1","Давление P4 вне допуска",listOf("77/12"),listOf(),listOf("0x00EE00")),
        Entry("7/2","Давление P42 вне допуска",listOf("69/12"),listOf(),listOf("0x00F000")),
        Entry("7/3","Давление P21 вне допуска",listOf("59/12"),listOf(),listOf("0x00F200")),
        Entry("7/4","Давление P22 вне допуска",listOf("62/12"),listOf(),listOf("0x00F400")),
        Entry("7/5","Давление P1 вне допуска",listOf("151/12"),listOf(),listOf("0x00EC00")),
        Entry("8/1","Неверная ориентация датчика поперечного ускорения",listOf("99/14"),listOf(),listOf("0x014D00")),
        Entry("8/3","Смещение нуля внутреннего акселерометра",listOf("99/14"),listOf(),listOf("0x014E00")),
        Entry("8/4","Отсутствует сигнал акселерометра",listOf("99/14"),listOf(),listOf("0x015000")),
        Entry("8/5","Недоступен сигнал внешнего акселерометра",listOf("99/14"),listOf(),listOf("0x01B000")),
        Entry("9/1","Длительное включение тормозов; несогласованность клапана",listOf("57/7"),listOf(),listOf("0x012D00")),
        Entry("9/2","Чрезмерная активность ABS",listOf("57/7"),listOf(),listOf("0x018E00")),
        Entry("9/3","Чрезмерная активность системы TRSP",listOf("57/7"),listOf(),listOf("0x015100")),
        Entry("10/1","Внутренняя ошибка ЭБУ; конкретный HEX уточняется диагностическим прибором",listOf("254/12"),listOf(),listOf()),
        Entry("10/2","Несоответствие конфигурации ЭБУ; конкретный HEX уточняется диагностическим прибором",listOf("254/13"),listOf(),listOf()),
        Entry("10/3","Сбой энергонезависимой памяти",listOf("254/13"),listOf(),listOf("0x018A00","0x018F00")),
        Entry("10/4","Не задана конфигурация ЭБУ",listOf("254/13"),listOf(),listOf("0x019900")),
        Entry("10/5","Не завершена проверка после установки",listOf("254/14"),listOf(),listOf("0x019A00")),
        Entry("11/1","Неполадка выхода контрольной лампы AUX7",listOf("152/12"),listOf(),listOf("0x01AF00")),
        Entry("11/2","Неполадка канала AUX1",listOf("152/12"),listOf(),listOf("0x006300")),
        Entry("11/3","Неполадка канала AUX2",listOf("152/12"),listOf(),listOf("0x006B00")),
        Entry("11/4","Электрическая неисправность дополнительного канала 4",listOf("152/12"),listOf(),listOf("0x01BA00")),
        Entry("11/6","Неполадка канала AUX3",listOf("152/12"),listOf(),listOf("0x007300")),
        Entry("11/9","Сбой программы дополнительных функций ADL",listOf("152/12"),listOf(),listOf("0x017E00","0x017F00")),
        Entry("11/10","Недостаточное давление питания",listOf("152/1","254/11","254/1"),listOf(),listOf("0x01A900","0x01AD00","0x01CD00")),
        Entry("11/11","Информационный сигнал контрольной лампы ADL",listOf("152/14"),listOf(),listOf("0x017C00","0x017D00")),
        Entry("12/1","Наступил срок обслуживания по дате или пробегу",listOf("153/0"),listOf(),listOf("0x019500","0x019700")),
        Entry("12/2","Измеренная нагрузка прицепа вне диапазона",listOf("69/13"),listOf(),listOf("0x012700")),
        Entry("12/3","Предупреждение об износе тормозных колодок",listOf("70/1"),listOf(),listOf("0x017B00")),
        Entry("12/4","Недостаточное давление P1; HEX 012400 относится к стоянке, 012500 к движению",listOf("254/11"),listOf(),listOf("0x012400","0x012500")),
        Entry("","Избыточное давление системы; поле блинк-кода в таблице неоднозначно",listOf("254/11"),listOf(),listOf("0x004800")),
        Entry("12/8","Не обнаружен информационный модуль TIM",listOf("254/11"),listOf(),listOf("0x01AA00")),
        Entry("13/4","Ошибка механического датчика нагрузки",listOf("69/13"),listOf(),listOf("0x01C200"))
    )
    val singleCount get()=single.size
    val multiCount get()=multi.size
    private fun rows(edition:DisplayReferenceEdition)=when(edition) {
        DisplayReferenceEdition.BENDIX_ADV_SINGLE -> single
        DisplayReferenceEdition.BENDIX_ADV_MC2 -> multi
        else -> emptyList()
    }
    private fun source(edition:DisplayReferenceEdition)=if(edition==DisplayReferenceEdition.BENDIX_ADV_SINGLE) SINGLE_SOURCE else MULTI_SOURCE
    private fun scope(edition:DisplayReferenceEdition)=if(edition==DisplayReferenceEdition.BENDIX_ADV_SINGLE) SINGLE_SCOPE else MULTI_SCOPE
    private fun keys(e:Entry)=listOfNotNull(e.blink.takeIf { it.isNotBlank() }?.let { "BLINK "+it })+e.sid.map{"SID "+it}+e.spn.map{"SPN "+it}+e.hex.map{it.uppercase(Locale.ROOT)}
    private fun canonical(input:String):String? {
        if(input.length>64||input.any{it.isISOControl()})return null
        val s=input.trim().uppercase(Locale.ROOT)
        if(Regex("0X[0-9A-F]{6}").matches(s))return s
        val m=Regex("(BLINK|SID|SPN) ([0-9]{1,6})/([0-9]{1,2})").matchEntire(s)?:return null
        val (kind,n,f)=m.destructured
        val first=n.toInt();val second=f.toInt()
        return "$kind $first/$second"
    }
    fun lookup(edition:DisplayReferenceEdition,input:String):DisplayLookup? {
        val key=canonical(input)?:return null
        val found=rows(edition).filter{key in keys(it)}
        if(found.isEmpty())return null
        val alternatives=found.joinToString(" / "){(it.blink.takeIf { b -> b.isNotBlank() } ?: "Блинк не уточнён")+": "+it.description}
        return DisplayLookup(edition.title, alternatives+(if(found.size>1) " — несколько вариантов; уточните исходный блинк/HEX." else ""),
            source(edition),true)
    }
    // Export keys include aliases; count of source rows remains separate.
    fun exportRows():List<TruckReferenceExportRow> = listOf(DisplayReferenceEdition.BENDIX_ADV_SINGLE,DisplayReferenceEdition.BENDIX_ADV_MC2).flatMap { edition ->
        rows(edition).flatMap(::keys).distinct().sorted().map { key ->
            val hit=checkNotNull(lookup(edition,key))
            TruckReferenceExportRow("trailer:"+edition.name,
                when { key.startsWith("BLINK ") -> "blink"; key.startsWith("SID ") -> "sid_fmi"; key.startsWith("SPN ") -> "spn_fmi"; else -> "internal_hex" },
                key,checkNotNull(hit.condition),source(edition),scope(edition))
        }
    }
}
