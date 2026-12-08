package ru.traksos.minidiagnostic

// Scoped manual references. Never select by SPN alone, vehicle make, or a guessed ECU.
// OEM PDF search-index text reviewed; original page image not accessible during review.
// Exact installed configuration and original manual must be verified before measuring.
internal data class MiniRepairMaterial(val title:String,val url:String)
internal data class MiniRepairReference(
    val scope:String,val location:String,val checks:List<String>,val measurements:List<String>,
    val wiring:String?,val materials:List<MiniRepairMaterial>,val originalPageReviewed:Boolean=false
)
internal object MiniRepairCatalog {
    private val mbsp=MiniRepairMaterial("WABCO MM1719 · измерения, стр. 7",
        "https://www.zf.com/public/org/ABSandESCMaintenanceManualformBSP_72549.pdf#page=11")
    private val mbspWiring=MiniRepairMaterial("WABCO MM1719 (05-20) · схема, рис. 4.1",
        "https://www.zf.com/products/media/automotive/cv/literature_downloads_wna/truck_solutions/abs_maintenance_manuals_/MM1719_web.pdf#page=15")
    private val mbspPins=MiniRepairMaterial("WABCO MM1719 (05-20) · контакты X1, таблица A",
        "https://www.zf.com/products/media/automotive/cv/literature_downloads_wna/truck_solutions/abs_maintenance_manuals_/MM1719_web.pdf#page=12")
    private val haldexTests=MiniRepairMaterial("Haldex EB+ Gen3 · 006300018 EN, измерения, стр. 109",
        "https://www.haldex.com/globalassets/europe/61.-documents/ebs-system/006300018_en.pdf#page=109")
    private val haldexCodes=MiniRepairMaterial("Haldex EB+ Gen3 · 006300018 EN, таблица DTC, стр. 110",
        "https://www.haldex.com/globalassets/europe/tag/eb/eb-files/006300018_en.pdf#page=110")
    private val mbspFmis=setOf(1,3,4,5,6,7,8,11)
    fun truck(family:TruckVendorFamily,spn:Int,fmi:Int,sid:Int?=null):MiniRepairReference? {
        val row=TruckVendorDtcCatalog.lookup(family,spn,fmi,sid)?:return null
        if(family==TruckVendorFamily.EATON_ULTRASHIFT_PLUS||family==TruckVendorFamily.EATON_FULLER_ADVANTAGE)EatonLegacyRepair.lookup(row)?.let{return it}
        if(family==TruckVendorFamily.EATON_ENDURANT_XD)EndurantXdRepair.lookup(row)?.let{return it}
        if(family==TruckVendorFamily.EATON_ENDURANT_HD)EndurantHdVehicleRepair.lookup(row)?.let{return it}
        if(family==TruckVendorFamily.EATON_ENDURANT_HD)EndurantHdActuatorRepair.lookup(row)?.let{return it}
        if(family==TruckVendorFamily.EATON_ENDURANT_HD)EndurantHdRepair.lookup(row)?.let{return it}
        if(family==TruckVendorFamily.BENDIX_EC80_ABS_ATC)return MiniBendixEc80Repair.lookup(row)
        if(family!=TruckVendorFamily.WABCO_MBSP||spn!=789||fmi !in mbspFmis||sid!=null)return null
        val focus=when(fmi){
            1,7,8->"Специалисту проверить установку датчика, крепление, зубчатое кольцо и сигнал; при необходимости состояние ступицы."
            3,4,5,6->"Специалисту проверить датчик отдельно, жгут, разъёмы и отсутствие повреждений изоляции."
            else->"Причина не определена: проверить цепь и сигнал по процедуре изготовителя."
        }
        return MiniRepairReference("Только WABCO mBSP ABS/ESC из североамериканского MM1719 (08-18/05-20), не TEBS и не универсальный ABS.",
            "Датчик скорости переднего левого колеса.",
            listOf(focus,"Перед измерениями зафиксировать машину, обесточить проверяемую цепь и подтвердить разъём по схеме конкретного автомобиля. Работы с тормозами — специалистом."),
            listOf("Отсоединённый датчик: 900–2000 Ом.",
                "Через жгут до разъёма ЭБУ: отличие от отдельного датчика не более 1 Ом.",
                "Изолированный жгут: не должно быть проводимости на питание или массу.",
                "Выход датчика: не менее 0,2 В AC при 30 об/мин колеса; проверка только на безопасном оборудованном стенде."),
            "Справочная цепь из MM1719: датчик передней левой оси → витая пара → X1.1 (L), X1.2 (H) блока mBSP. Не использовать как распиновку неизвестного ЭБУ.",
            listOf(mbsp,mbspWiring,mbspPins))
    }
    fun display(edition:DisplayReferenceEdition,code:String):MiniRepairReference? {
        if(edition!=DisplayReferenceEdition.HALDEX_GEN3_INFO1)return null
        val row=DisplayReferenceLookup.find(edition,code.trim())?.takeIf{it.exactPair}?:return null
        val match=Regex("S(1A|1B|2A|2B) (CONT|SIGNAL|OUTPUT)").matchEntire(code.trim())
        if(match==null){
            val key=code.trim()
            val focus=when{
                key.startsWith("PWR ISO") -> "Проверить питание тягача, предохранители и кабель ISO 7638 по схеме."
                key.startsWith("PWR ") -> "Сверить напряжение питания на ЭБУ и состояние массы; не подменять код номинальным напряжением."
                key.startsWith("TOWED CAN") -> "Проверить кабель и разъём связи тягач–прицеп, топологию и схему."
                key.startsWith("ECU ") -> "Сохранить отчёт, проверить питание и конфигурацию; не программировать блок по одному коду."
                key.startsWith("AUX") -> "Определить назначение дополнительной цепи по конфигурации, затем проверить её жгут."
                key.contains("SC") || key.contains("OC") -> "Проверить указанную цепь, разъём, жгут и компонент по схеме."
                key.contains("SLOW REC") -> "Проверить соответствующий колесный узел, сигнал и механическую часть тормоза."
                else -> "Сверить указанное условие с таблицей DTC, проверить относящийся к нему компонент и связанные ошибки."
            }
            val values=when(key){
                "PWR LO VOLT" -> listOf("Условие этого DTC: менее 8 В при возбуждении соленоида подачи тормозного давления. Это порог ошибки, не нормальное питание.")
                "PWR HI VOLT" -> listOf("Условие этого DTC: более 32 В. Это порог ошибки, не допустимый рабочий диапазон.")
                else -> emptyList()
            }
            return MiniRepairReference("Haldex EB+ Gen3, Info Centre 1. Ориентировочная проверка по справочному DTC, не полный заводской алгоритм.",
                row.component?:"Компонент не определён",listOf(focus,"Работы с тормозами — специалистом на неподвижном зафиксированном прицепе."),
                values,null,listOf(haldexCodes,haldexTests))
        }
        val sensor=match.groupValues[1]
        val focus=when(match.groupValues[2]){
            "CONT"->"Проверить цепь датчика и удлинителя на обрыв и замыкание."
            "SIGNAL"->"Проверить закрепление датчика и кабеля, импульсное кольцо, разъёмы и состояние изоляции."
            else->"Проверить выходной сигнал, установку и состояние датчика, целостность цепи."
        }
        return MiniRepairReference("Только Haldex EB+ Gen3, Info Centre 1, руководство 006300018 EN; не EB+ Gen1/Gen2/Gen4.",
            "Колёсный датчик канала "+sensor+". Физическое колесо уточнить по конфигурации прицепа.",
            listOf(focus,"Перед измерениями обесточить проверяемую цепь и зафиксировать прицеп. Работы с тормозами — специалистом."),
            listOf("Между A и B отсоединённого от ЭБУ датчика: более 1,0 и менее 2,4 кОм.",
                "Сигнал отсоединённого датчика: не менее 0,2 В AC при одном обороте за 2 секунды; только на безопасном стенде."),
            "Датчик "+sensor+" → кабель/удлинитель → соответствующий канал EB+ Gen3. Конкретные пины и расположение колеса по схеме установленной конфигурации; универсальной распиновки здесь нет.",
            listOf(haldexTests,haldexCodes))
    }
    // Examples only; no claim that the selected trailer has this axle layout.
    fun modelMaterials(targetId:String?):List<MiniRepairMaterial> = when(targetId){
        "zf-tebs-e" -> listOf(
        MiniRepairMaterial("Пример схемы TEBS E: двухосный прицеп с центральными осями, 4S/2M или 2S/2M (841 601 327 0)",
            "https://www.wabco-customercentre.com/catalog/docs/8416013270_002_en.pdf"),
        MiniRepairMaterial("Пример схемы TEBS E: двухосный полуприцеп, 2S/2M, стальная подвеска (841 701 278 0)",
            "https://www.wabco-customercentre.com/catalog/docs/8417012780_002_en.pdf")
    )
        "haldex-eb2" -> listOf(MiniRepairMaterial("Haldex EB+ Gen2 · разъёмы и схема 911-440-001",
            "https://www.haldex.com/globalassets/europe/61.-documents/ebs-system/000700341_gb.pdf#page=11"))
        else -> emptyList()
    }
    fun displayForTarget(targetId:String,code:String,component:String,condition:String):MiniRepairReference? {
        val matches=ReferenceSelection.forTarget(targetId).mapNotNull{edition->
            val row=DisplayReferenceLookup.find(edition,code)
            if(row?.exactPair==true&&row.component==component&&row.condition==condition)display(edition,code)else null
        }.distinct()
        return matches.singleOrNull()
    }
}
