package ru.traksos.minidiagnostic

// SD-13-4983 pp19–23 visually checked against original PDF, 03 Dec 2026.
// Applies to EC-80 ABS/ATC, not ESP/ESP+ or trailer TABS.
// Pin numbers below are ONLY for the cab-mounted harness view in the manual.
internal object MiniBendixEc80Repair {
    private const val PDF="https://n0c357rmy1njbuit2friqwu.blob.core.windows.net/documents/kOQV8oi2I0EBhB_SD-13-4983_1_US_000.pdf"
    private const val SCOPE="Bendix EC-80 ABS/ATC, SD-13-4983 US 000. Не ESP/ESP+ и не прицепной TABS. Контакты только для исполнения с ЭБУ в кабине; сверить вид разъёма жгута, конфигурацию и маркировку."
    private val source=MiniRepairMaterial("SD-13-4983 · полный заводской документ",PDF)
    private fun page(n:Int,title:String)=MiniRepairMaterial("SD-13-4983 · стр. $n · $title",PDF+"#page="+n)
    private val wheels=mapOf(
        2 to ("левая сторона управляемой оси" to "X2.5 (+), X2.8 (−)"),
        3 to ("правая сторона управляемой оси" to "X2.11 (+), X2.14 (−)"),
        4 to ("левая сторона ведущей оси" to "X2.15 (+), X2.18 (−)"),
        5 to ("правая сторона ведущей оси" to "X1.10 (+), X1.11 (−)"),
        14 to ("левая сторона дополнительной оси" to "X3.11 (+), X3.14 (−), только ATC 6 датчиков"),
        15 to ("правая сторона дополнительной оси" to "X3.12 (+), X3.15 (−), только ATC 6 датчиков"))
    private val valves=mapOf(
        7 to ("левая сторона управляемой оси" to "X2.1 HLD, X2.2 REL, X2.3 CMN"),
        8 to ("правая сторона управляемой оси" to "X2.4 HLD, X2.7 REL, X2.6 CMN"),
        9 to ("левая сторона ведущей оси" to "X2.16 HLD, X2.17 REL, X2.12 CMN"),
        10 to ("правая сторона ведущей оси" to "X2.10 HLD, X2.13 REL, X2.9 CMN"),
        16 to ("левая сторона дополнительной оси" to "X3.4 HLD, X3.7 REL, X3.6 CMN, только ATC 6 датчиков"),
        17 to ("правая сторона дополнительной оси" to "X3.10 HLD, X3.13 REL, X3.9 CMN, только ATC 6 датчиков"))
    private const val SAFE="Измерения выполняет специалист на неподвижной зафиксированной машине, при безопасно обесточенной цепи. Не подавать внешнее питание на контакты ЭБУ."
    fun lookup(row:TruckVendorDtc):MiniRepairReference? {
        if(row.family!=TruckVendorFamily.BENDIX_EC80_ABS_ATC)return null
        // Single exact blink label only. Ambiguous alternatives never get numeric tests.
        val m=Regex("блинк-код ([0-9]{1,2})-([0-9]{1,2})\\)").find(row.description)
        val a=m?.groupValues?.get(1)?.toIntOrNull()
        val b=m?.groupValues?.get(2)?.toIntOrNull()
        val wheel=wheels[a]
        if(wheel!=null&&b in setOf(1,2,3,4,5,6,7,10)){
            val checks=when(b){
                3->"Проверить сопротивление цепи, изоляцию и разъёмы."
                7->"Сверить размер и давление шин и число зубьев импульсного кольца."
                10->"Сверить наличие дополнительных датчиков, проводку и конфигурацию; настройки самостоятельно не менять."
                5->"Проверить кольцо, люфт ступицы, крепление датчика и механическую часть тормоза."
                else->"Проверить установку датчика, кольцо, люфт ступицы, жгут и сигнал."
            }
            val values=if(b in setOf(7,10))emptyList()else listOf(
                "На отсоединённом разъёме жгута ЭБУ между проводами датчика: 1500–2500 Ом.",
                "Проводники датчика относительно массы и питания: нет проводимости.",
                "Сигнал: более 0,25 В AC при ~0,5 оборота/с, только на оборудованном стенде.")
            return MiniRepairReference(SCOPE,"Колёсный датчик: "+wheel.first,listOf(checks,SAFE),values,
                "Со стороны жгута ЭБУ (cab-mount): "+wheel.second+". Сверить рисунок на стр. 20.",
                listOf(page(19,"местоположение и причины"),page(20,"измерения и контакты")),true)
        }
        val valve=valves[a]
        if(valve!=null&&b in 1..8){
            val values=if(b==8)emptyList()else listOf("REL–CMN и HLD–CMN: 4,9–5,5 Ом.",
                "REL–HLD: 9,8–11,0 Ом.","REL/HLD/CMN относительно массы и питания: нет проводимости.")
            return MiniRepairReference(SCOPE,"Модулятор давления PMV: "+valve.first,
                listOf(if(b==8)"Сверить установленный модулятор, проводку и конфигурацию ЭБУ." else "Проверить историю перенапряжения, цепи клапана и разъёмы; затем сопротивление.",SAFE),values,
                "Со стороны жгута ЭБУ (cab-mount): "+valve.second+". HLD — удержание, REL — сброс, CMN — общий.",
                listOf(page(21,"местоположение и причины"),page(22,"измерения и контакты")),true)
        }
        if(a==18&&b in 1..4){
            return MiniRepairReference(SCOPE,"Клапан тягового контроля TCV (если установлен).",
                listOf(if(b==4)"Сверить наличие клапана, монтаж и конфигурацию ATC." else "Проверить жгут, разъёмы и пневмолинии клапана.",SAFE),
                if(b==4)emptyList()else listOf("TCV–TCV Common: 7–19 Ом.","Цепь относительно массы и питания: нет проводимости."),
                "Со стороны жгута ЭБУ (cab-mount): X1.4 общий, X1.5 TCV.",listOf(page(23,"расположение, измерения и контакты")),true)
        }
        // Other existing exact DTCs retain their OEM code descriptions; these
        // are orientation / triage notes, not a fully reviewed repair procedure.
        val subject=row.description.substringBefore(" (блинк-код").substringBefore(":")
        return MiniRepairReference(SCOPE+" Остальные коды: ориентировочная проверка, без утверждения точного алгоритма ремонта.",
            subject,listOf("Сопоставить точный блинк-код с таблицей SD-13-4983, проверить связанные неисправности и конфигурацию.",SAFE),
            emptyList(),null,listOf(source),false)
    }
}
