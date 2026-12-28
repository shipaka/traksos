package ru.traksos.minidiagnostic

/** Source-backed equipment selections, not a series-wide authorization.
 * A year only narrows the offer. The exact build, connector, cable and
 * diagnostic link still need one-shot confirmation before the existing reader.
 */
internal object MiniPilotJ1939 {
    data class Profile(val make:String,val label:String,val years:IntRange,
        val check:String,val cable:String,val route:CdpJ1939Route,val event:String)
    private const val CD_CABLE="Проверенный совместимый переходник CDP+: C (+) на 6, D (-) на 14. Другие пары не объединены."
    private const val OBD_CABLE="Проверенный прямой кабель CDP+: 3 на 3 и 11 на 11, питание и масса по схеме. Пары не объединены."

    // Mack MD OEM 2022 pp32–37, 2024 section 3; VECU5 2025 pp17,41–42,52.
    // https://tt.macktrucks.com/media/files/parts-and-service/support/body-builders/manuals/medium-duty-manuals/2022/md-section-3-document.pdf#page=35
    // https://www.macktrucks.com/media/files/body-builder/2024/mmd-section-3-final-22052024.pdf#page=39
    // https://www.macktrucks.com/media/files/body-builder/2025/mmd-vecu5-final.pdf#page=41
    // https://www.macktrucks.com/parts-and-services/support/body-builders/manuals/medium-duty/
    // The 2022–24 filter reflects document editions, not a proof of every MY.
    // DL10 is a dedicated emissions/Cummins diagnostic link; DL1 is separate.
    private fun mack(model:String,vecu5:Boolean,engine:Boolean):Profile {
        val generation=if(vecu5)"VECU5 / US2021" else "US2017"
        val hardware=if(vecu5)"VECU5, изготовлен не ранее 01.01.2025, US2021" else
            "архитектура до VECU5, US2017 по схемам MD 2022/2024"
        val system=if(engine)"двигатель (9 контактов)" else "шасси (16 контактов)"
        val link=if(engine)"Круглая зелёная колодка: DL10, C (+)/D (-), 500 кбит/с." else
            "Колодка OBD13: DL1, 3 (+)/11 (-), 250 кбит/с. 6/14 — ISO, а не эта сеть."
        return Profile("Mack","$model · Cummins $generation · $system",
            if(vecu5)2025..2025 else 2022..2024,
            "США, $model, дизель Cummins B6.7, $hardware, не MD Electric. $link Сверить по схеме именно этого шасси; ответы DM1/DM2 пока не подтверждены.",
            if(engine)CD_CABLE else OBD_CABLE,
            if(engine)CdpJ1939Route.CAN_6_14_500 else CdpJ1939Route.CAN_3_11_250,
            "MACK_"+model+"_"+(if(vecu5)"VECU5" else "US2017")+"_"+(if(engine)"DL10" else "DL1"))
    }

    // International wiring S08317 p33 (02/2006–08/2007);
    // S08332 pp28–30 (from 09/2007, end date unknown).
    // https://www.international.com/-/media/Project/TratonGroup/International/International/Vehicles/Resources/Tem-Body-Builder/Body-Resources-Media/CIRCUIT-DIAGRAMS-DOCUMENTS/s08317.pdf#page=33
    // https://www.international.com/-/media/Project/TratonGroup/International/International/Vehicles/Resources/Tem-Body-Builder/Body-Resources-Media/CIRCUIT-DIAGRAMS-DOCUMENTS/s08332.pdf#page=36
    // OEM black Type I part K020529 https://tools.international.com/product/K020529/
    // OEM bulletin IK0800080 https://static.nhtsa.gov/odi/tsbs/2017/MC-10130822-9999.pdf
    // The separate 16-contact connector is J2284 ABS, F/G on A is J1708.
    private fun cf(model:String,late:Boolean):Profile {
        val period=if(late)"с 09.2007 (схема S08332)" else "02.2006–08.2007 (схема S08317)"
        return Profile("International","$model · CityStar · $period",
            if(late)2007..2007 else 2006..2007,
            "США, $model, выпуск $period. Подтвердить месяц изготовления, штатную чёрную 9-контактную Type I колодку A(237), J1939 C (+)/D (-), 250 кбит/с. Не отдельная колодка B J2284 ABS и не F/G J1708.",
            CD_CABLE,CdpJ1939Route.CAN_6_14_250,"INTL_"+model+"_"+(if(late)"S08332" else "S08317"))
    }
    val profiles:List<Profile> = buildList {
        for(model in listOf("MD6","MD7")) for(vecu5 in listOf(false,true)) for(engine in listOf(false,true))
            add(mack(model,vecu5,engine))
        for(model in listOf("CF500","CF600")) for(late in listOf(false,true))add(cf(model,late))
        // OEM wiring C7H Nano+TFT 2022-01 with VCU, state 30.07.2022 sheet 10:
        // https://disk.yandex.ru/i/eILKFH-sySOInw
        // PCAN-H 0.75KC -> XOBD 11; PCAN-L 0.75KD -> XOBD 12.
        // Sinotruk training §1.2.1: P-CAN J1939 250, D-CAN UDS 500:
        // https://manualmachine.com/sinotruk/c7h/28646993-service-manual/
        // Existing BC route only with this exact confirmed equipment + cable.
        add(Profile("SITRAK","C7H · Nano+TFT / VCU · P-CAN",2022..2022,
            "Только C7H Nano+TFT с VCU, схема 2022-01, состояние 30.07.2022: XOBD P-CAN, J1939 250, 11 (+)/12 (-). D-CAN 6/14 UDS 500 сюда не относится. Сверить именно эту комплектацию; DM1/DM2 на машине не подтверждены.",
            "Проверенный прямой кабель CDP+ соединяет 11 с 11 и 12 с 12, питание и масса по схеме. Пары не объединены.",
            CdpJ1939Route.CAN_11_12_250,"SITRAK_C7H_NANOTFT_VCU_2022"))
    }
    private fun label(make:String?,model:String?)=profiles.singleOrNull{it.make==make && it.label==model}
    fun exactLabel(make:String?,model:String?)=label(make,model)!=null
    fun years(make:String?,model:String?)=label(make,model)?.years
    fun offer(v:MiniSelectedRead)=label(v.make,v.model)?.takeIf{v.system==null && v.year in it.years}
    fun expand(t:TruckCandidate):TruckCandidate {
        val labels=profiles.filter{it.make==t.maker}.map{it.label}
        return if(labels.isEmpty())t else t.copy(families=(t.families+labels).distinct())
    }
    fun pilot(make:String?,model:String?)=exactLabel(make,model) || MiniNinePinRead.newCascadiaLabel(make,model) || MiniNinePinRead.fawLabel(make,model)

    // Manufacturer illustrations and one real CF capture prove the available
    // reference, not a chassis MY or DM1/DM2. Keep the existing names disabled
    // in the J1939 picker. No selector is inferred from this note.
    fun reference(make:String?,model:String?):String?=when {
        make=="DAF" && model in setOf("CF","CF65","CF75","CF85","CF 65","CF 75","CF 85","XF","XF105","XF 105") ->
            "Справка A100: год и сеть диагностики не подтверждены"
        make=="SITRAK" && model in setOf("C7H","C9H","C7H Nano+TFT") -> "Справка: сеть диагностики не подтверждена"
        make=="Shacman" && model=="F3000" -> "Cummins ISM · уточните выход переходника и скорость"
        make=="IVECO" && model in setOf("Stralis","Trakker") -> "Справка: SAE J1939 диагностика не подтверждена"
        else -> null
    }
}
