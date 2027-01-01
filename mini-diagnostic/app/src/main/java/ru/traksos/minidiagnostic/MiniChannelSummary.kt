package ru.traksos.minidiagnostic

/** Read-only projection. No adapter, saved routes or cable approvals. */
internal fun miniChannelSummary(maker:TruckCandidate,model:String,year:Int):String {
    val make=maker.maker
    val v=MiniSelectedRead.truck(VehicleKind.TRUCK,maker,model,year,null)
        ?.takeIf{year in MiniReadModels.years(make,model)} ?: return "Вне диапазона профиля"
    val oem=MiniOemCoverageIndex.status(make,model,year)
    val offer=MiniSelectedSae.offer(v)
    val secondary=MiniNinePinRead.secondary(v,false)
    return buildList<String>{
        add("Фирменное · "+oem.label)
        if(make=="Scania" && model in setOf("4 series","94","114","124","144","164","D-94","R-94","R-114","R-124","R-164")){
            add("Только круглый K1 · ориентир для проверки снятого переходника Scania 16 W074062662.")
            add("CDP+ → K1 по таблице кабеля. 1 → 8 K, 11 → 10 L. Встречается исполнение без провода 1. Дополнительная пара 3 → 12 и 9 → 15.")
            add("На шасси с отдельной диагностикой подвески ELC по TI 12-98 06 12 T контакты K1/12 K и K1/15 L идут к C5003/2 и C5003/1. Проверьте жгут 1 424 635. В ранней схеме ELC подключён к C56/DIA6.")
            add("Сверьте схему шасси и прозвоните обесточенный кабель отдельно от машины и прибора. Не ставьте перемычки. Выбор линии по этой таблице отключён.")
        }
        if(oem.scaniaAddresses>0){
            add("Scania S6 · 250 кбит/с · фирменная диагностика по зелёной CAN через C479")
            if(model=="G" && year==2011)
                add("Выезд Mini v11 · 8 списков из 27 адресов, 39 кодов. Селектор 1 команды 66A не определяет пару контактов.")
            add("Кандидат для проверки на K1 — 6/14 по вторичной таблице P/R/T. Для G нужна схема шасси. Не переносить на J1939 или питание.")
        }
        if(offer==null){
            add("SAE J1939 · линия и скорость не установлены")
            MiniPilotJ1939.reference(make,model)?.let{add(it)}
        }else{
            add("SAE J1939 · варианты на стороне CDP+")
            add(offer.routes.joinToString(" • "){it.label})
            if(offer.routes.distinctBy{it.routeCode}.size<offer.routes.size)
                add("Для одной пары нужна одна скорость по схеме шасси.")
            val exact=MiniIncompleteProfiles.exact(v)
            when {
                exact!=null -> add(exact.note)
                model.endsWith(" · OBD13 напрямую") -> add("OBD13 · 3/11 J1939. Пара 6/14 относится к другой сети.")
                offer.scope=="DUAL_CANDIDATE" -> add("Кандидаты CAN1 и CAN4. Сверьте полярность и назначение по схеме X6000.")
                else -> add(offer.note)
            }
            if(secondary!=null){
                add("Отдельный вариант с другим подключением · "+secondary.candidateLines.joinToString{it.label})
                add(secondary.vehicleCheck+" "+secondary.cableCheck)
            }
            add("Перед опросом сверьте исполнение и кабель. Ответ ЭБУ по этой карточке не подтверждён.")
        }
        // Volvo VN/VHD/VAH VECU5 section 3, pp.41–42,65 (10/2024).
        // Mack MD VECU5 section 3 pp.41–43,52 (03/2025).
        val cummins=make=="Volvo" && model in setOf("VN","VHD","VAH") && year in 2021..2024
        val md=make=="Mack" && year==2025 && model in setOf("MD6","MD7")
        if(cummins || md)add("Справка · США/Канада, VECU5 с Cummins, 9 контактов. C/D — DL10 двигателя, F/G — отдельная DL1. Скорости уточнить по исполнению. Не объединять пары. Это не выбор линии.")
    }.joinToString("\n")
}

/** Vehicle-side references only. Never pass these pins to a transport selector. */
internal fun miniChassisNotes(make:String,model:String,year:Int):String {
    val brand=when(make){
        "Renault Trucks" -> "Renault"
        "Shacman" -> "SHACMAN"
        "IVECO" -> "Iveco"
        else -> make
    }
    val exact=when {
        brand=="Mercedes-Benz" && model in listOf("Actros 2","Actros 3","Actros 4") ->
            "Actros MP"+model.last()
        else -> model
    }
    val scania=if(ScaniaS6.supports(make,model,year))
        "Фирменная сеть · Scania, проверка VCI2 и C479, стр. 7\n"+
        "https://www.vk-sto.by/DOC/narushenie_svjazi_s_bortovymi_blokami_upravlenija_.pdf#page=7\n"+
        "Справочная таблица по другим сериям · "+KwpVehicleRouteReference.SCANIA_SOCKET+"\n"
        else ""
    return scania+KwpVehicleRouteReference.candidates(brand,exact,year).joinToString("\n\n"){doc->
        val origin=when(doc.level){
            KwpVehicleRouteReference.SourceLevel.OEM_REFERENCE -> "Заводская документация"
            KwpVehicleRouteReference.SourceLevel.SCANNER_REFERENCE -> "Справочник сканера"
            KwpVehicleRouteReference.SourceLevel.SECONDARY_CONFLICTING -> "Есть противоречия в источниках"
            KwpVehicleRouteReference.SourceLevel.SECONDARY_UNCONFIRMED -> "Вторичный источник, требует проверки"
        }
        buildList<String>{
            add(doc.connector+" · "+origin+" · "+doc.sourceYear)
            add(doc.scope)
            doc.buses.forEach{bus->
                val speed=bus.bitrateKbps?.let{"$it кбит/с"} ?: "скорость не указана"
                add("${bus.kind} · ${bus.pinA}/${bus.pinB} · $speed · ${bus.label}")
            }
            KwpVehicleRouteReference.linesForYear(doc,year).forEach{line->
                add("Контакт ${line.pin} · "+listOfNotNull(line.name,line.wire,line.endpoint).joinToString(" · "))
            }
            add(doc.excluded)
            add(doc.source)
        }.joinToString("\n")
    }
}
