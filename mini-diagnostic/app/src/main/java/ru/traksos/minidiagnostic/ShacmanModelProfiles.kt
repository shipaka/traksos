package ru.traksos.minidiagnostic

// Manufacturer product pages: named equipment candidates only, not verified DTC/ECU applicability.
internal object ShacmanModelProfiles {
    const val SCOPE="Конфигурации из каталогов производителя и поставщиков, не подтверждение комплектации по VIN, диагностических пределов или поддержки чтения ЭБУ. Сверить маркировку агрегата."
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
            Fact("Двигатели","Weichai / Cummins; 270–460 л.с.",TruckSystem.ENGINE),
            Fact("Коробки передач","FAST / ZF; AMT 13/16, MT 9/10/12",TruckSystem.TRANSMISSION),
            Fact("Допустимые нагрузки осей из каталога","Передняя 7,5/9,5 т; задняя 13/16 т; не подменять данные таблички ТС",TruckSystem.UNKNOWN)
        )),
        Profile("H3000S","https://www.shacman.com/product/3000-series/h3000/",listOf(
            Fact("Топливный бак в описанном варианте H3000S","700 л; не норма заправки всех машин",TruckSystem.ENGINE),
            Fact("Дополнительное оснащение","Защита боковых панелей, водяного бака и поддона; дополнительный топливный фильтр",TruckSystem.ENGINE)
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
        )),
        Profile("H6000","https://www.shacman.com/upload/file/2025/02/19/a7fdba95bac74bff90e7756aff66743d.pdf#page=13",listOf(Fact("Сведения о семействе","Многоцелевые тяжёлые перевозки",TruckSystem.UNKNOWN))),
        Profile("M6000","https://www.shacman.com/upload/file/2025/02/19/a7fdba95bac74bff90e7756aff66743d.pdf#page=13",listOf(Fact("Сведения о семействе","Средние и короткие маршруты; межгород и холодильные перевозки",TruckSystem.UNKNOWN))),
        Profile("L6000","https://www.shacman.com/upload/file/2025/02/19/a7fdba95bac74bff90e7756aff66743d.pdf#page=13",listOf(Fact("Сведения о семействе","Городские и короткие логистические маршруты",TruckSystem.UNKNOWN))),
        Profile("L5000","https://www.shacman.com/upload/file/2025/02/19/a7fdba95bac74bff90e7756aff66743d.pdf#page=14",listOf(Fact("Сведения о семействе","Короткие маршруты; грузовое и строительное применение",TruckSystem.UNKNOWN))),
        Profile("M3000","https://www.global.shacman.com/development-history",listOf(Fact("Сведения о семействе","Начало выпуска семейства: 2011 год",TruckSystem.UNKNOWN))),
        Profile("M3000S","https://www.shacman-group.com/models/shacman-m3000/",listOf(Fact("Сведения о семействе","В каталоге поставщика присутствуют также электрические тягачи M3000S; не считать все машины дизельными",TruckSystem.UNKNOWN))),
        Profile("X9","https://www.shacman-group.com/models/shacman-x9/",listOf(Fact("Сведения о семействе","Семейство присутствует в каталоге поставщика, включая автоцистерну; двигатель и ЭБУ требуют отдельной сверки",TruckSystem.UNKNOWN))),
        Profile("F2000","https://m.en.weichai.com/products_and_service/our_business/vehicles_and_engines/shaanxi_automobile/201402/t20140218_2569.htm",listOf(
            Fact("Варианты двигателя","Weichai Euro III/IV или Cummins Euro III/IV/V",TruckSystem.ENGINE),
            Fact("Мощность в карточке Weichai","260–420 л.с.; диапазон каталога, не параметр конкретного двигателя",TruckSystem.ENGINE),
            Fact("Крутящий момент в карточке Weichai","1100–1750 Н·м; не диагностический предел",TruckSystem.ENGINE),
            Fact("Коробка передач в карточке Weichai","FAST, 12 передач вперёд и 2 назад",TruckSystem.TRANSMISSION)
        )),
        Profile("X3S","https://www.shacmangroup.com/x3s-product/",listOf(
            Fact("Варианты двигателей по каталогу поставщика","Cummins / Yuchai; точное семейство и ЭБУ сверить",TruckSystem.ENGINE),
            Fact("Мощность тягача 6×4","385–490 л.с. (перечисленные варианты)",TruckSystem.ENGINE),
            Fact("Экологические исполнения","Тягач 6×4: Euro II/III/V; самосвалы: также Euro VI",TruckSystem.ENGINE),
            Fact("КПП тягача 6×4","12JSD200T-B / 12JSDX220T-B",TruckSystem.TRANSMISSION),
            Fact("КПП самосвала 8×4","FAST 10JSD180 / 12JSD200T-B",TruckSystem.TRANSMISSION)
        ))
    )
    fun find(maker:String?,model:String?):Profile? =
        if(!maker.equals("Shacman",ignoreCase=true))null else entries.singleOrNull{it.model.equals(model,ignoreCase=true)}
}
