package ru.traksos.minidiagnostic

/** Finding aids only. An engine or manufacturer reference never creates
 * a model, a connection, an ECU match or consent. No external requests. */
internal object MiniChassisDocuments {
    data class Guide(val note:String,val sources:List<Pair<String,String>>) {
        val references get()=sources.joinToString("\n\n"){it.first+"\n"+it.second}
    }
    private val byMake=buildMap<String,Guide> {
        fun addGuide(labels:String,detail:String,vararg refs:Pair<String,String>) {
            val guide=Guide(detail,refs.toList())
            for(make in labels.split('|'))check(put(make,guide)==null)
        }
        addGuide("Mercedes-Benz",
            "Определить заводской тип и поколение. Для Actros, Antos и Arocs семейства 963/964 тип указан на табличке в проёме пассажирской двери. В XENTRY WIS подобрать схему конкретного шасси. В сравнении четырёх поколений Actros у 1843, 1846 и 1848 встречается OM 501 LA, у 1851 указан OM 471 LA. Это примеры. По одному числу переносить профиль MP3 нельзя.",
            "XENTRY WIS" to "https://service-info.mercedes-benz-trucks.com/media/wysiwyg/XWIS/XWIS_Broschuere_EN.pdf#page=3",
            "Табличка 963/964" to "https://manuals.daimlertruck.com/truckownermanuals/assets/Actros_963-964/pdf/BADiBA_SFTP_Actros_Antos963_Arocs964_04-14_1_en_GB.pdf#page=416",
            "Примеры Actros" to "https://download.eurotransport.de/daimler/lastautoomnibus/2017/lastauto_omnibus_20_Jahre_Actros.pdf#page=16")
        addGuide("Scania",
            "По номеру шасси уточнить заводскую комплектацию в ICS или SPII. Затем проверить тип двигателя, поколение электросистемы и назначение сервисной колодки. Чертёж шасси ICD сам по себе протокол не подтверждает.",
            "Scania ICS" to "https://bodybuilder.scania.com/trucks/en/drawings-and-3d/icd-and-ics.html",
            "Scania SPII" to "https://bodybuilder.scania.com/trucks/en/tools-and-services/individual-chassis-information.html")
        addGuide("Volvo",
            "Уточнить модель и исполнение по номеру шасси в Driver Guide. Демонстрационная машина не заменяет выбранное шасси. Отдельно запросить схему диагностического разъёма и шлюза для этого исполнения.",
            "Volvo Trucks Driver Guide" to "https://www.volvotrucks.com/en-en/trucks/information-and-tools/driver-guide.html")
        addGuide("КамАЗ",
            "В системе документации КамАЗ искать по VIN или шасси. Если установлен Cummins, дополнительно подобрать схему двигателя по ESN. Сверить её с проводкой шасси до диагностического разъёма.",
            "Поиск документации КамАЗ" to "https://guide.kamaz.ru/api/staticfiles/Guide_KAMAZ_2.0.pdf#page=9",
            "Схемы Cummins" to "https://www.cummins.com/en-ame/support/manuals")
        addGuide("МАЗ",
            "Нужен полный индекс с буквами и суффиксами. Пример заводского руководства охватывает конкретные исполнения 6430, 6312, 5440 и 5340. Для дизеля ЯМЗ-5340 или ЯМЗ-536 экологического класса 4/5 проверить применимость инструкции 5340.3902250 ИС. Для газовых вариантов применяется отдельная инструкция.",
            "Исполнения МАЗ" to "https://mazcom.ru/upload/iblock/dd5/dd5ec46bb263fbadb0cb1f261dd3393e.pdf#page=1",
            "Документация ЯМЗ" to "https://www.ymzdiesel.ru/info/page/tech")
        addGuide("Урал",
            "Найти руководство по полному индексу машины и проверить дополнения. Если установлен дизель семейства ЯМЗ-536 класса 4/5, уточнить комплектацию по 536.3902150 РЭ и указания по диагностике в 5340.3902250 ИС.",
            "АЗ Урал" to "https://shop.uralaz.ru/docs/rukovodstva-po-ekspluatatsii/",
            "Документация ЯМЗ" to "https://www.ymzdiesel.ru/info/page/tech")
        addGuide("ГАЗ",
            "Проверить сначала маркировку двигателя. Для дизеля ЯМЗ-5340 класса 4/5 сверить применимость 5340.3902250 ИС. Для Cummins искать схему двигателя по ESN. Для других двигателей эти документы не подходят. Проводку шасси уточнить отдельно.",
            "Документация ЯМЗ" to "https://www.ymzdiesel.ru/info/page/tech",
            "Схемы Cummins" to "https://www.cummins.com/en-ame/support/manuals")
        addGuide("IVECO",
            "В Easy Guide найти руководство для нужного VIN или QR-кода. Сверить исполнение и поколение. Для опроса дополнительно установить тип ЭБУ и маршрут от колодки по сервисной схеме.",
            "IVECO Easy Guide" to "https://play.google.com/store/apps/details?hl=en&id=com.cnhi.iveco.easyguide")
        addGuide("DAF",
            "В DAF RMI сначала выбрать машину по VIN. В Wiring diagrams найти нужный блок, цепь диагностики, разъёмы и промежуточный шлюз. Протокол чтения проверить в процедуре диагностики.",
            "Поиск VIN" to "https://rmi.daf.com/en/standard-navigation/vehicle-identification/vin",
            "Схемы DAF RMI" to "https://rmi.daf.com/en/standard-navigation/retrieve-information-packages/wiring-diagrams")
        addGuide("MAN",
            "В MAN Service Portal выбрать машину по VIN или номеру автомобиля и раздел Circuit Diagrams. Сверить исполнение диагностической колодки и подключение нужного блока.",
            "Портал MAN" to "https://www.man.eu/uk/en/services-accessories/workshop-services/workshop-information/workshop-portal.html",
            "Разделы руководства" to "https://public.man.eu/media/service/asp/media/en/auftritte/portal/_sonstiges_/quick_guide/quick_guide_1/Quick-Guide_ASP_Nutzung_Informationspakete.pdf#page=5")
        addGuide("Renault Trucks",
            "Для поддерживаемого шасси открыть Driver Guide по номеру шасси и сверить комплектацию. Схему и протокол диагностики запросить отдельно.",
            "Renault Trucks Driver Guide" to "https://driverguide.renault-trucks.com/")
        addGuide("Isuzu",
            "Для американского рынка выбрать в Isuzu ESI модельный год, серию и исполнение. Проверить наличие руководства. Доступность бюллетеней и руководств различается. Искать двигатель и ABS раздельно.",
            "Isuzu ESI" to "https://www.isuzutruckservice.com/esi_help.php")
        addGuide("Ford Trucks",
            "В iTrucks выбрать спецификацию автомобиля и электрическую схему. Проверить маршрут от диагностической колодки до нужного блока. Этот источник относится к Ford Trucks.",
            "Ford Trucks Service Information" to "https://www.fordtrucks.com.tr/en/service-info")
        addGuide("Hino",
            "Для американского исполнения по модельному году проверить разделы схем, кабины и шасси, затем руководство нужного двигателя. Для других рынков требуется своя документация.",
            "Hino USA" to "https://www.hino.com/parts-service/service")
        addGuide("Freightliner|Western Star",
            "Для шасси, доступного в DTNA EZWiring, проверить серийный номер, модель и дату изготовления. Найти нужный жгут, тип колодки и моторную сеть. Руководство к системе поиска не устанавливает распиновку.",
            "DTNA EZWiring" to "https://dtnacontent-dtna.prd.freightliner.com/content/dam/public/ApplicationHelp/excelerator/EZ%20Wiring%20User%20Guide.pdf#page=8")
        addGuide("Mitsubishi Fuso",
            "Для рынка США проверить доступность документации по конкретной серии и году. Материалы OBD-II применимы только в заявленной области. Не переносить их на другие рынки.",
            "Руководства Fuso" to "https://mitfuso.com/en-us/literature",
            "Сервисная информация США" to "https://mitfuso.com/en-us/services/odb2-tech-info")
        addGuide("Mack",
            "Проверить год, модель и назначение выводов. В разделе для кузовостроителей приведены схемы интерфейсов. Для сервисного разъёма нужна отдельная схема шасси.",
            "Mack Wiring Diagrams" to "https://www.macktrucks.com/parts-and-services/support/body-builders/wiring-diagrams/")
        addGuide("International",
            "Сверить точную серию и дату изготовления со списком Circuit Diagrams. Для отсутствующих схем требуется доступ к сервисной документации International.",
            "Схемы International" to "https://www.international.com/products/resources/tem-body-builder/body-resources")
        addGuide("Kenworth",
            "У T680 и T880 в указанном руководстве жгут кабины зависит от шасси. Для любой серии найти схему именно своей комплектации. Если установлен Cummins, отдельно сверить электрическую схему двигателя по ESN.",
            "Пример T680 и T880" to "https://www.kenworth.com/media/1gznmubb/kenworth-t680-t880-body-builder-manual-2017.pdf#page=175",
            "Схемы Cummins" to "https://www.cummins.com/en-ame/support/manuals")
        addGuide("Peterbilt",
            "Проверить модель и год по руководствам Peterbilt. Для Cummins отдельно определить схему двигателя по ESN. Назначение сервисной колодки проверить по схеме шасси.",
            "Peterbilt Manuals" to "https://www.peterbilt.com/resources/manuals",
            "Схемы Cummins" to "https://www.cummins.com/en-ame/support/manuals")
        addGuide("Foton|JAC|Dongfeng|Shacman|FAW|HOWO|SITRAK",
            "Только если на двигателе указана марка Cummins, подобрать схему по серийному номеру двигателя ESN. Она помогает проверить моторный жгут. Отдельно нужны схема конкретного шасси, шлюз и протокол. Для остальных двигателей этот источник не подходит.",
            "Схемы двигателей Cummins" to "https://www.cummins.com/en-ame/support/manuals")
    }
    fun forMake(make:String):Guide?=byMake[make]
    val makes get()=byMake.keys
}
