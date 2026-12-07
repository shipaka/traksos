package ru.traksos.minidiagnostic

// Weichai WP12 Euro IV operation/maintenance manual, July 2007.
// Numeric facts and ECU-side A contacts visually checked against PDF pp. 11,12,41.
// No vehicle-to-engine or ECU-part fitment inference.
internal object ShacmanWp12Manual {
    const val SOURCE = "https://shacman-f3000.ru/wp-content/uploads/2023/06/wp12-e40.-rukovodstvo-po-ekspluataczii-i-obsluzhivaniyu.pdf"
    const val SCOPE = "Только подтверждённая маркировка WP12 E40 Евро IV. Для контактов дополнительно сверить номер ЭБУ и идентичность схемы разъёма A на стр. 41. Это не распиновка разъёмов самих датчиков."
    data class Variant(val model:String,val powerKw:Int,val torqueNm:Int)
    data class Fact(val label:String,val value:String,val page:Int)
    val variants = listOf(
        Variant("WP12.375E40",276,1800),
        Variant("WP12.400E40",294,1920),
        Variant("WP12.430E40",316,2060),
        Variant("WP12.460E40",338,2110)
    )
    fun find(engine:String?):Variant? = variants.singleOrNull{it.model.equals(engine?.trim(),ignoreCase=true)}
    val specs = listOf(
        Fact("Рабочий объём","11,596 л",11),
        Fact("Цилиндры / порядок работы","6 в ряд / 1–5–3–6–2–4",11),
        Fact("Диаметр цилиндра / ход","126 / 155 мм",11),
        Fact("Степень сжатия","17:1",11),
        Fact("Холодный зазор впуска / выпуска / EVB","0,4 / 0,6 / 0,4 мм",11),
        Fact("Начало открытия термостата","83 °C",11),
        Fact("Давление масла (табл. 2-1; режим в строке не указан)","350–550 кПа (3,5–5,5 бар)",11),
        Fact("Давление масла на холостом ходу","не менее 100 кПа (1 бар)",11),
        Fact("Объём масла для грузовика (табл. 2-1)","28 л; при обслуживании контролировать уровень по щупу",11),
        Fact("Номинальная частота вращения четырёх вариантов","1900 об/мин",12),
        Fact("Диапазон максимального крутящего момента","1000–1400 об/мин",12)
    )
    val circuits = listOf(
        Fact("Датчик оборотов вентилятора","A13 сигнал, A51 возврат, A21 опорное питание 5 В",41),
        Fact("Датчик давления рампы","A07 опорное 5 В, A26 сигнал, A25 возврат",41),
        Fact("Комбинированный датчик наддува","A09 опорное 5 В, A43 давление, A42 возврат, A27 температура",41),
        Fact("Комбинированный датчик масла","A24 опорное 5 В, A44 давление, A57 возврат, A59 температура",41),
        Fact("Температура ОЖ","A28 сигнал, A29 возврат",41),
        Fact("Датчик коленвала","A39 сигнал, A54 обратная линия CRSNEG, A38 линия G_R_CRS по схеме",41),
        Fact("Датчик распредвала","A37 сигнал, A52 обратная линия CASNEG, A53 линия G_R_CAS по схеме",41),
        Fact("Дозатор топлива","A04/A05; не подавать внешнее питание",41),
        Fact("Форсунка цилиндра 1","A33/A16",41),
        Fact("Форсунка цилиндра 3","A47/A17",41),
        Fact("Форсунка цилиндра 2","A48/A18",41),
        Fact("Форсунка цилиндра 5","A31/A01",41),
        Fact("Форсунка цилиндра 6","A32/A02",41),
        Fact("Форсунка цилиндра 4","A46/A03",41)
    )
    // A user assertion controls manual display only, never ECU identification or live access.
    fun circuitsFor(engine:String?,diagramConfirmed:Boolean):List<Fact> =
        if(diagramConfirmed&&find(engine)!=null)circuits else emptyList()
    fun available(maker:String?,system:TruckSystem):Boolean =
        maker.equals("Shacman",ignoreCase=true)&&system==TruckSystem.ENGINE
    fun pageUrl(page:Int)=SOURCE+"#page="+page
}
