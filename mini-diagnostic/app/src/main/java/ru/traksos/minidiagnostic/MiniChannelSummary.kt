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
        if(oem.scaniaAddresses>0)add("Scania S6 · 250 кбит/с · отдельный фирменный профиль")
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
    return KwpVehicleRouteReference.candidates(brand,exact,year).joinToString("\n\n"){doc->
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
