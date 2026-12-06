package ru.traksos.minidiagnostic

// Reference facts, not a VIN fitment registry or live ECU thresholds.
internal object ShacmanServiceManualFacts {
    const val WP10 = "https://www.manualslib.com/manual/3164885/Weichai-Wp10-Series.html?page="
    const val SHACMAN = "https://shacman.ru/upload/iblock/16c/gstjuq5ir5rnv9f2bpqidpmpzj8ruxmb.pdf#page="
    data class Fact(val label:String,val value:String,val source:String)
    data class Group(val id:String,val title:String,val scope:String,val system:TruckSystem,val model:String?,val facts:List<Fact>)
    private fun wp(label:String,value:String,page:Int)=Fact(label,value,WP10+page)
    // PDF printed page n is zero-based PDF index n, so URL page is n+1.
    private fun sh(label:String,value:String,page:Int)=Fact(label,value,SHACMAN+(page+1))
    val groups = listOf(
        Group("wp10-four-valve","WP10 — четырёхклапанный дизель China IV/V",
            "Только исполнение, соответствующее этому руководству Weichai. Не WP10NG, WP10H или произвольный WP10.",
            TruckSystem.ENGINE,null,listOf(
                wp("Рабочий объём","9,726 л",8),
                wp("Диаметр цилиндра / ход","126 / 130 мм",8),
                wp("Степень сжатия","17:1",8),
                wp("Порядок работы цилиндров","1–5–3–6–2–4",8),
                wp("Холодный зазор впуска / выпуска","0,4 / 0,6 мм",23),
                wp("Зазор EVB","0,4 мм; порядок регулировки по рис. 5-11",24),
                wp("Фазы впуска при указанном зазоре","открытие 20° до ВМТ, закрытие 34° после НМТ",8),
                wp("Фазы выпуска при указанном зазоре","открытие 49° до НМТ, закрытие 21° после ВМТ",8),
                wp("Датчик коленвала","снаружи картера маховика",42),
                wp("Датчик идентификации цилиндра","на ТНВД",42),
                wp("Зазор датчиков синхронизации","обычно 1 ± 0,5 мм; сверить конкретный датчик и монтаж",42),
                wp("Электросхема EDC17","схема жгута автомобиля; распиновка здесь не перенесена",41)
            )),
        Group("x6000-wp13","X6000 — WP13 Euro V",
            "Раздел 4.20 руководства SHACMAN. Сверить маркировку двигателя и исполнение автомобиля. Не переносить на WP13NG и другие модели.",
            TruckSystem.ENGINE,"X6000",listOf(
                sh("WP13 480 — мощность / момент","353 кВт при 1600 об/мин; 2500 Н·м",523),
                sh("WP13 520 — мощность / момент","382 кВт при 1600 об/мин; 2500 Н·м",523),
                sh("WP13 550 — мощность / момент","404 кВт при 1600 об/мин; 2600 Н·м",523),
                sh("Диапазон максимального момента","900–1300 об/мин",523),
                sh("Цилиндры / объём","6 в ряд / 12,9 л",523),
                sh("Диаметр / ход","130 / 162 мм",523),
                sh("Порядок работы","1–5–3–6–2–4",523),
                sh("Внимание: противоречие по заправке масла","На стр. 525 указано 23 л, на стр. 442 — 35–41 л. Не использовать как универсальный объём; сверить поддон, щуп и регламент по VIN.",525),
                sh("Сопоставляемый раздел ТО","стр. 442; объём WP13 зависит от исполнения, контроль уровня по щупу",442)
            )),
        Group("x6000-zf","X6000 — коробки ZF",
            "Только указанные маркировки коробок. С ретардером и без него разные объёмы; проверить уровень по инструкции ZF.",
            TruckSystem.TRANSMISSION,"X6000",listOf(
                sh("12TX2420TD AMT — масло","ZF-Ecofluid M 02E",525),
                sh("12TX2420TD AMT — заправка","13,5 л; с ретардером 23,5 л",525),
                sh("16S2531TO МКПП — масло","ZF-Ecofluid M",525),
                sh("16S2531TO МКПП — заправка","14,5 л; с ретардером 25,4 л",525)
            )),
        Group("x6000-voith","X6000 — ретардер Voith VR115CT",
            "Только отдельный контур ретардера VR115CT. Не смешивать с объёмом КПП.",
            TruckSystem.RETARDER,"X6000",listOf(
                sh("Жидкость","Voith VR Fluid S 10W-40",525),
                sh("Справочный заправочный объём","6,4 л",525)
            )),
        Group("x6000-susp","X6000 — рессорная подвеска",
            "Раздел 4.21; относится только к рессорным исполнениям, не к ECAS.",
            TruckSystem.SUSPENSION,"X6000",listOf(
                sh("Передняя рессора","2 листа",524),
                sh("Задняя, один мост","5 листов",524),
                sh("Задняя, два моста","3 листа",524)
            ))
    )
    fun available(maker:String?,model:String?,system:TruckSystem):List<Group> =
        if(!maker.equals("Shacman",ignoreCase=true)) emptyList()
        else groups.filter{it.system==system&&(it.model==null||it.model.equals(model,ignoreCase=true))}
}
