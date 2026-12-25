package ru.traksos.minidiagnostic

/** Manufacturer-document notes only. Model labels index documents, not compatible routes.
 * These notes never enter an Autocom command, line selection or live-read registry. */
internal object MiniIsuzuJ1939Reference {
    private fun e(models:String,period:String,configuration:String,finding:String,limitation:String,vararg sources:String) =
        MiniJ1939CivilReference.Evidence("Isuzu",models.split('|'),period,configuration,finding,limitation,sources.toList())
    val entries = listOf(
        e("N series|Elf", "Раннее руководство N*R, точный MY не установлен", "4HK1-TC, заводское руководство, печатная стр.87",
            "Диагностика ECM KWP2000, контакт 7; ABS Class2, контакт 2.", "Не присваивать эту схему всем N-series. SAE J1939-73 DM1/DM2 через DLC не подтверждены.",
            "https://manuals-free.com/uploads/files/2021-10/1633686657_isuzu-4hk-1-engine-service-manual-kopija.pdf#page=88"),
        e("N series|Elf", "MY2008, руководство 4HK1 LG4HKED-WE-0871", "4HK1 Euro4 против исполнения except Euro4",
            "Euro4: диагностический CAN DLC 6H/14L, отдельный CAN между блоками. Except Euro4: ECM KWP2000 контакт 7; внутренний CAN не предназначен для сканера; ABS Class2 контакт 2.", "Наличие CAN не доказывает SAE J1939-73, скорость или пригодность Mini. Документ различает комплектации.",
            "https://www.manualzz.com/doc/70922644/isuzu-2008my-n-series-workshop-manual", "https://www.manualslib.com/manual/2911724/Isuzu-2008my-N-Series.html"),
        e("N series|Elf", "MY2008, заводское руководство 4JJ1", "4JJ1 Euro4 / except Euro4, §§1A-47–50",
            "Euro4: отдельный диагностический CAN 6H/14L; except Euro4: keyword-интерфейс.", "Не переносить на все NLR/NMR/NNR, не считать CAN доказательством DM1/DM2.",
            "https://www.manualslib.com/manual/3063786/Isuzu-N-2008-Series.html"),
        e("N series|Elf", "Руководство Euro V, мексиканский рынок, редакция 2020", "4HK1, 16-контактный B31, раздел 1A",
            "CAN ECM к сканеру отделён от межблочной сети; в руководстве тормозной системы EHCU есть внутренняя J1939 (25H/15L).", "Это разные сети; контакты блока не равны DLC. DM1/DM2 через DLC не доказаны; не переносить на российский рынок.",
            "https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/01_ENGINE_4HK1/1A%284HK1%29-Troubleshooting.pdf#page=10",
            "https://www.isuzumex.com.mx/socioComercial/Manuales%2C%20Euro%20V/VL08%20D-Gr_4HK1_GExp_MEX/04_BRAKE/18B%28%29-en.pdf#page=28"),
        e("N series|NQR|Npr", "MY2017–2024 и MY2025+; американский N Diesel", "OEM Body Builder 2026, стр.15.35–15.36",
            "До MY2025 опциональный FMS-конвертер; с MY2025+ штатная односторонняя телематика FMS и отдельный жгут I7F 7552536010 (6→9 контактов). Только чтение FMS J1939.", "Это НЕ штатный диагностический OBD и не разрешение посылать DM1/DM2. Не распространять на дизельные Isuzu РФ.",
            "https://www.isuzutruckservice.com/pdf/BodyBuilder/2026/26BBG_Sec15%20N-Series%20Diesel%20Cab%20Chassis%20Electrical%2017-JUNE-2025.pdf#page=35"),
        e("N series|NQR", "MY2021, американское бензиновое NQR/NRR Class 5", "6.0L PSI, презентация Isuzu WTS20, слайд 20",
            "Документирован отдельный 9-контактный интерфейс J1939 500 кбит/с C/D и отдельная фирменная PSI пара H/J.", "Уже существующий узкий профиль NQR не расширяется этим примечанием. Не переносить на дизель, другие рынки, годы или ECU; ответ машины требует проверки.",
            "https://dejana.com/wp-content/uploads/2020/04/WTS20-Isuzu-chassis-update-presentation.pdf#page=20"),
        e("N series|F series|Forward", "Применимость IDSS кабелей по годам и моделям не опубликована", "OEM Isuzu Diagnostic Service System",
            "Одни исполнения имеют вторичную CAN в DLC, другие отдельный 10-контактный Mimamori для ABS; отдельно продаётся 9-контактный HDOBD адаптер.", "Универсальная схема Isuzu по 16-контактному DLC и назначению линий не доказана. Кабель сам по себе не доказывает SAE DM1/DM2.",
            "https://www.isuzutruckservice.com/store.php?category=11"),
        e("N series|Elf|NQR|Npr|NLR|NMR|NNR|NPS", "Российские коммерческие исполнения ELF, каталог без точного MY", "N-series РФ; например NQR90L 4HK1 Euro5",
            "Российский модельный каталог отделён от американских бензиновых исполнений.", "Наличие модели/двигателя не доказывает SAE J1939-73 или контакты. Проверять комплектацию и сеть по отдельному сервисному документу.",
            "https://isuzu-ekb.ru/public/cat/models/2-elfcat-n-series.pdf", "https://isuzu36.ru/elf95"),
        e("F series|Forward|FSR|FVR", "Российский каталог Euro5; дата выпуска конкретного шасси не указана", "FSR34 6HK1-TCN / FVR34 6HK1-TCC, каталог FORWARD, стр.4",
            "Модель, рынок и двигатель подтверждены изготовительским каталогом.", "DLC, шина, скорость и SAE DM1/DM2 не установлены; не подменять американским FTR с Cummins.",
            "https://isuzu11.ru/upload/uf/8dd/396d2d3t39kuab25btrh4paxgndl8sl4/cat-forward.pdf#page=4"),
        e("Giga|CYZ", "Российские коммерческие исполнения, каталог без точного MY", "GIGA CYZ52 / 6WG1-TCR Euro5",
            "Модель и двигатель подтверждены каталогом дилера.", "SAE DM1/DM2 на конкретном DLC не установлены, не распространять на EXZ/CXY и другие моторы.",
            "https://isuzu-ekb.ru/models/giga/isuzu-giga-33.0-64.html", "https://www.isuzu-petersburg.ru/assets/files/trucks/giga.pdf#page=12"),
        e("F series|Forward", "Руководство MY2008–2009, не универсальный период", "6HK1 F/G workshop manual, заводской документ на зеркале",
            "Except Euro4: сканер использует Keyword, внутренний CAN только между блоками (§1A-55).", "Нет доказательства стандартных SAE DM1/DM2 на DLC; не заменять фирменное чтение универсальным.",
            "https://www.scribd.com/document/545215555/Isuzu-Engine-Control-System-6HK1-Model-2008-2009-MY-F-G-Series-Workshop-Manual"),
        e("N series|Elf|F series|Forward", "Декабрь 2006 и май 2007; новый ELF/FORWARD объявлен март 2023", "Заводская хронология ELF=N, FORWARD=F",
            "Смена поколения подтверждена корпоративными документами. Это ориентиры пересмотра совместимости, не автоматические модельные годы.", "Не переносить интерфейс между поколениями или экспортными рынками; год, мотор, ECU и DLC сверяются отдельно.",
            "https://www.isuzu.co.jp/world/company/investor/financial/pdf/annual07e_all.pdf#page=46", "https://www.isuzu.co.jp/world/company/investor/stock/pdf/invitation_121.pdf#page=26", "https://www.isuzu.co.jp/world/product/truck/"),
        e("Giga", "28 октября 2015: запуск нового поколения в Японии", "GIGA / C&E, сначала отдельные исполнения шасси",
            "Изготовитель объявил обновление поколения; поздние исполнения и двигатели требуют собственной сверки.", "Это не универсальная граница года экспорта и не доказательство диагностического SAE J1939.",
            "https://www.isuzu.co.jp/world/newsroom/assets/pdf/20151028_01.pdf#page=1", "https://www.isuzu.co.jp/world/product/truck/"),
        e("N series|Elf|F series|Forward|Giga", "Текущая японская номенклатура; не исторические MY", "OEM обозначения двигателей и семейств",
            "ELF: 4JJ1/4HK1/4JZ1; FORWARD: 4HK1/6HK1/6NX1; GIGA: 6NX1/6UZ1/6WG1. Есть отдельные газовые исполнения.", "Модельный код и двигатель не равны совместимости диагностики. Не применять один маршрут ко всем.",
            "https://www.isuzu.co.jp/faq/car/"),
        e("N series|F series|Forward", "EU RMI, MY2014 и новее", "OEM Repair and Maintenance Information, J2534",
            "Завод указывает доступность ремонтной информации для европейских N/F и совместимый интерфейс J2534.", "J2534 — интерфейс средства диагностики, не SAE J1939-73. Разъём, скорость и DM1/DM2 для конкретных машин не подтверждены.",
            "https://rmi.isuzu.co.jp/introduction")
    )
    fun forModel(make:String?,model:String?)=entries.filter{it.make==make && it.models.any{m->m.equals(model,ignoreCase=true)}}
}
