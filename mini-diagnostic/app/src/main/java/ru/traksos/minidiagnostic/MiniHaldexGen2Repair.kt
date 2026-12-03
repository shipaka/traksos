package ru.traksos.minidiagnostic

// Haldex EB+ Gen2 000700341_GB pages 11,12,17 visually checked.
// The code table remains scoped to Info Centre 1; AUX function is configurable.
internal object MiniHaldexGen2Repair {
    private const val PDF="https://www.haldex.com/globalassets/europe/61.-documents/ebs-system/000700341_gb.pdf"
    private const val SCOPE="Haldex EB+ Gen2, руководство 000700341_GB; не переносить на другие поколения."
    private val connector=MiniRepairMaterial("Разъёмы блока · стр. 11",PDF+"#page=11")
    private val wiring=MiniRepairMaterial("Электрическая схема 911-440-001 · стр. 12",PDF+"#page=12")
    private val test=MiniRepairMaterial("Контрольные измерения · стр. 17",PDF+"#page=17")
    fun find(code:String,row:DisplayLookup):MiniRepairReference? {
        val m=Regex("S(1A|1B|2A|2B) (CONT|SIGNAL|OUTPUT)").matchEntire(code)
        if(m!=null){
            val channel=m.groupValues[1]
            return MiniRepairReference(SCOPE,"Колёсный датчик канала "+channel+"; ось уточняется по комплектации.",
                listOf("Проверить кабель, разъёмы, крепление и импульсное кольцо. Измерения специалистом на зафиксированном прицепе."),
                listOf("Отключённый датчик A–B: более 1,0 и менее 2,4 кОм.",
                    "Сигнал A–B: не менее 0,2 В AC при одном обороте за 2 секунды; только на безопасном стенде."),
                "Датчик → кабель → маркированное гнездо SEN "+channel+" блока; см. рис. 15, 16.",
                listOf(connector,wiring,test),true)
        }
        if(code.matches(Regex("AUX[1-5]"))){
            return MiniRepairReference(SCOPE,"Выход/вход "+code+"; назначение зависит от конфигурации.",
                listOf("Установить назначение AUX по параметрам прицепа и рис. 15; специалисту проверить подключённое устройство и его кабель."),
                if(code in listOf("AUX1","AUX2","AUX3"))listOf("Только если к этому выходу подключён именно COLAS или ILAS-E из руководства: отключённая обмотка более 79 и менее 96 Ом. Не применять к другим AUX-устройствам.")else emptyList(),
                "Гнездо "+code+" → соответствующий внешний жгут. Не назначать устройство по номеру AUX.",
                listOf(connector,wiring,test),true)
        }
        if(code=="PWR ISO7638 FAIL"){
            return MiniRepairReference(SCOPE,"Питание от ISO 7638.",
                listOf("Сверить предохранители тягача, штатный кабель и разъёмы; квалифицированному специалисту проверить питание и массы по схеме."),
                emptyList(),"Разъём питания ISO 7638 → штатный кабель → вход блока. Схема 911-440-001, рис. 16.",listOf(connector,wiring),true)
        }
        val general=MiniRepairOrientation.reference(SCOPE,row.component,row.condition,row.source)
        return general.copy(materials=(general.materials+connector+wiring+test).distinct())
    }
}
