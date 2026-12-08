package ru.traksos.minidiagnostic

// Official powertrain and safety descriptions; never diagnostic signatures or live ECU support.
internal object VolvoCurrentPowertrainReference {
    val entries = listOf(
        TruckFamilyReference("volvo-current-d17-600","Volvo",setOf("FH16","FH16 Aero"),TruckSystem.ENGINE,
            "D17 600",TruckReferenceType.POWERTRAIN_FAMILY,"Euro 6; 17,3 л, 6 цилиндров; 441 кВт, 3000 Н·м при 900–1380 об/мин. Вариант поколения с 2024 г.; не все FH16.","https://www.volvotrucks.com/ru-kz/trucks/models/volvo-fh16/specifications.html"),
        TruckFamilyReference("volvo-current-d17-700","Volvo",setOf("FH16","FH16 Aero"),TruckSystem.ENGINE,
            "D17 700",TruckReferenceType.POWERTRAIN_FAMILY,"515 кВт, 3400 Н·м при 938–1400 об/мин. Сверить установленный двигатель и год.","https://www.volvotrucks.com/ru-kz/trucks/models/volvo-fh16/specifications.html"),
        TruckFamilyReference("volvo-current-d17-780","Volvo",setOf("FH16","FH16 Aero"),TruckSystem.ENGINE,
            "D17 780",TruckReferenceType.POWERTRAIN_FAMILY,"574 кВт, 3800 Н·м при 1008–1400 об/мин. Не D16; заводская таблица DTC не получена.","https://www.volvotrucks.com/ru-kz/trucks/models/volvo-fh16/specifications.html"),
        TruckFamilyReference("volvo-current-ato3112","Volvo",setOf("FH16","FH16 Aero"),TruckSystem.TRANSMISSION,
            "ATO3112",TruckReferenceType.POWERTRAIN_FAMILY,"Заявленная конфигурация FH16 D17 600; входной предел 3150 Н·м. Не диагностический норматив.","https://www.volvotrucks.com/ru-kz/trucks/models/volvo-fh16/specifications.html"),
        TruckFamilyReference("volvo-current-ato3512","Volvo",setOf("FH16","FH16 Aero"),TruckSystem.TRANSMISSION,
            "ATO3512",TruckReferenceType.POWERTRAIN_FAMILY,"Конфигурация D17 700; входной предел 3550 Н·м.","https://www.volvotrucks.com/ru-kz/trucks/models/volvo-fh16/specifications.html"),
        TruckFamilyReference("volvo-current-ato3812","Volvo",setOf("FH16","FH16 Aero"),TruckSystem.TRANSMISSION,
            "ATO3812",TruckReferenceType.POWERTRAIN_FAMILY,"Конфигурация D17 780; входной предел 3800 Н·м.","https://www.volvotrucks.com/ru-kz/trucks/models/volvo-fh16/specifications.html"),
        TruckFamilyReference("volvo-current-d13-2026","Volvo",setOf("FH","FH Aero","FM","FMX"),TruckSystem.ENGINE,
            "D13 — платформа 2026",TruckReferenceType.POWERTRAIN_FAMILY,"Анонс 2026: 380–560 л.с., 1800–2900 Н·м. Поэтапный выход по рынкам; не присваивать прежним D13K.","https://www.volvotrucks.com/en-en/news-stories/press-releases/2026/may/volvo-trucks--all-new-combustion-engine-platform--superior-fuel-.html"),
        TruckFamilyReference("volvo-current-g13","Volvo",setOf("FH","FH Aero","FM"),TruckSystem.ENGINE,
            "G13 — газовый",TruckReferenceType.POWERTRAIN_FAMILY,"Газовая версия; до 500 л.с. и 2800 Н·м. Идентифицировать фактическое исполнение; дизельные процедуры не переносить.","https://www.volvotrucks.com/en-en/trucks/volvo-truck-engines.html"),
        TruckFamilyReference("volvo-current-d8","Volvo",setOf("FE","FL"),TruckSystem.ENGINE,
            "D8 — 8 л",TruckReferenceType.POWERTRAIN_FAMILY,"6 цилиндров; линейка 250–350 л.с., доступность зависит от модели и рынка.","https://www.volvotrucks.com/en-en/trucks/volvo-truck-engines.html"),
        TruckFamilyReference("volvo-current-d5","Volvo",setOf("FL"),TruckSystem.ENGINE,
            "D5 — 5 л",TruckReferenceType.POWERTRAIN_FAMILY,"4 цилиндра; 210/240 л.с. в каталоге; не все FL.","https://www.volvotrucks.com/en-en/trucks/volvo-truck-engines.html"),
        TruckFamilyReference("volvo-current-e-axle-2026","Volvo",setOf("FH Aero Electric"),TruckSystem.TRANSMISSION,
            "E-axle / 6-ступенчатая КПП",TruckReferenceType.POWERTRAIN_FAMILY,"Анонс 14.04.2026: версия увеличенного запаса хода, два двигателя, до 460 кВт. Не все FH Aero Electric.","https://www.volvotrucks.com/en-en/news-stories/press-releases/2026/apr/volvo-launches-new-electric-trucks---with-ranges-up-to-700-km.html"),
        TruckFamilyReference("volvo-current-e-drive-2026","Volvo",setOf("FH Electric","FM Electric","FMX Electric"),TruckSystem.TRANSMISSION,
            "Электропривод / 8-ступенчатая КПП",TruckReferenceType.POWERTRAIN_FAMILY,"Анонс 14.04.2026: новое поколение, два электродвигателя, до 540 кВт. Не прежняя электрическая I-Shift.","https://www.volvotrucks.com/en-en/news-stories/press-releases/2026/apr/volvo-launches-new-electric-trucks---with-ranges-up-to-700-km.html"),
        TruckFamilyReference("volvo-current-fe-drive","Volvo",setOf("FE Electric"),TruckSystem.TRANSMISSION,
            "Два электродвигателя / 2-ступенчатая КПП",TruckReferenceType.POWERTRAIN_FAMILY,"До 225 кВт длительной мощности по текущей спецификации; ревизию уточнить.","https://www.volvotrucks.com/en-en/trucks/electric/volvo-fe-electric.html"),
        TruckFamilyReference("volvo-current-fl-drive","Volvo",setOf("FL Electric"),TruckSystem.TRANSMISSION,
            "Один электродвигатель / 2-ступенчатая КПП",TruckReferenceType.POWERTRAIN_FAMILY,"До 180 кВт длительной мощности по текущей спецификации; ревизию уточнить.","https://www.volvotrucks.com/en-en/trucks/electric/volvo-fl-electric.html"),
        TruckFamilyReference("volvo-current-fm-low-entry","Volvo",setOf("FM Low Entry"),TruckSystem.VEHICLE_CONTROL,
            "Электрическая силовая линия FM Low Entry",TruckReferenceType.POWERTRAIN_FAMILY,"Электромобиль, не дизельный FM. Идентифицировать комплектацию по VIN; HV работы только специалистом.","https://www.volvotrucks.com/en-en/trucks/electric/volvo-fm-low-entry.html"),
        TruckFamilyReference("volvo-current-hv-safety","Volvo",setOf("FH Electric","FH Aero Electric","FM Electric","FMX Electric","FM Low Entry","FE Electric","FL Electric"),TruckSystem.VEHICLE_CONTROL,
            "Защита высоковольтной системы",TruckReferenceType.POWERTRAIN_FAMILY,"Контроль изоляции и температуры; это описание функции, не название ЭБУ и не DTC. Не вскрывать HV, не измерять высокое напряжение обычным мультиметром, не обходить блокировки; направлять в обученный сервис. Руководство по конкретному ТС: vehicleinfo.volvotrucks.com.","https://www.volvotrucks.com/en-en/trucks/electric/FAQ/faq-safety.html")
    )
}
