package ru.traksos.minidiagnostic

// Manufacturer product pages: named equipment candidates only, not verified DTC/ECU applicability.
internal object ShacmanModelProfiles {
    const val SCOPE="Конфигурации из каталога производителя, не подтверждение комплектации по VIN, диагностических пределов или поддержки чтения ЭБУ. Сверить маркировку агрегата."
    data class Fact(val label:String,val value:String,val system:TruckSystem)
    data class Profile(val model:String,val source:String,val facts:List<Fact>)
    val entries=listOf(
        Profile("F3000","https://www.shacman.com/product/3000-series/f3000/",listOf(
            Fact("Двигатели","Weichai / Cummins",TruckSystem.ENGINE),
            Fact("Коробки передач","FAST, механические 10/12 передач",TruckSystem.TRANSMISSION),
            Fact("Экологические классы","Euro II–V (глобальный каталог)",TruckSystem.ENGINE),
            Fact("Мощность в каталоге","300–550 л.с.",TruckSystem.ENGINE)
        )),
        Profile("X3000","https://shacman.com/product/3000-series/x3000/",listOf(
            Fact("Двигатели","Weichai / Cummins",TruckSystem.ENGINE),
            Fact("Коробки передач","FAST / ZF, AMT или MT",TruckSystem.TRANSMISSION),
            Fact("Ассистенты","LDWS, TPMS, мониторинг усталости, круговой обзор",TruckSystem.VEHICLE_CONTROL),
            Fact("Мощность в каталоге","340–560 л.с.",TruckSystem.ENGINE)
        )),
        Profile("X5000","https://www.shacman.com/product/5000-series/x5000/",listOf(
            Fact("Двигатели","Weichai / Cummins; 11–13 л",TruckSystem.ENGINE),
            Fact("Коробки передач","FAST",TruckSystem.TRANSMISSION),
            Fact("Мощность в каталоге","345–560 л.с.",TruckSystem.ENGINE)
        )),
        Profile("X6000","https://www.shacman.com/product/6000-series/x6000/",listOf(
            Fact("Двигатели","Weichai / Cummins",TruckSystem.ENGINE),
            Fact("Коробки передач","FAST / Eaton / ZF; не считать все варианты доступными в РФ",TruckSystem.TRANSMISSION),
            Fact("Тормозные системы","EBS, ESC, ASR, AEBS",TruckSystem.BRAKES),
            Fact("Ассистенты","LDWS, мониторинг водителя, TPMS, PEPS",TruckSystem.VEHICLE_CONTROL),
            Fact("Подвеска шасси","Рессорная или пневматическая",TruckSystem.SUSPENSION)
        )),
        Profile("H3000","https://www.shacman.com/product/3000-series/h3000/",listOf(
            Fact("Двигатели","Weichai / Cummins; до 440 л.с.",TruckSystem.ENGINE),
            Fact("Коробки передач","FAST",TruckSystem.TRANSMISSION),
            Fact("Ведущие мосты","HANDE",TruckSystem.UNKNOWN)
        )),
        Profile("H3000S","https://www.shacman.com/product/3000-series/h3000/",listOf(
            Fact("Топливный бак в описанном варианте H3000S","700 л; не норма заправки всех машин",TruckSystem.ENGINE),
            Fact("Дополнительное оснащение","Защита бака, поддона и дополнительный топливный фильтр",TruckSystem.ENGINE)
        )),
        Profile("L3000","https://www.shacman.com/product/3000-series/l3000/",listOf(
            Fact("Двигатели","Weichai / Cummins; 180–300 л.с.",TruckSystem.ENGINE),
            Fact("Коробки передач","FAST / ZF; AMT 8, MT 8/9",TruckSystem.TRANSMISSION),
            Fact("Подвеска шасси","Рессорная",TruckSystem.SUSPENSION)
        )),
        Profile("H6000e","https://www.shacman.com/product/6000-series/h6000e/",listOf(
            Fact("Архитектура","Электрическая платформа; один или два мотора либо e-axle",TruckSystem.VEHICLE_CONTROL),
            Fact("Тяговая батарея","Платформы 600/800 В; 200–800 кВт·ч (варианты каталога, не диагностические пределы)",TruckSystem.VEHICLE_CONTROL),
            Fact("Контроллеры","Интеграция MCU и TCU; BMS, управление температурой",TruckSystem.VEHICLE_CONTROL),
            Fact("Торможение","Рекуперативное и механическое торможение",TruckSystem.BRAKES)
        ))
    )
    fun find(maker:String?,model:String?):Profile? =
        if(!maker.equals("Shacman",ignoreCase=true))null else entries.singleOrNull{it.model.equals(model,ignoreCase=true)}
}
