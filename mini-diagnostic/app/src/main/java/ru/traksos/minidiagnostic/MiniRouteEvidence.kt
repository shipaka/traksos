package ru.traksos.minidiagnostic

/** Read-only documentation. No connection or consent is derived from these notes. */
internal object MiniConnectionSourceNote {
    private const val yamz="ЯМЗ-530 · инструкция по диагностике, с. 9. Указаны SAE J1939 и CAN 6H/14L. Скорость и вывод сети на колодку конкретного шасси нужно сверить.\nhttps://www.vk-sto.by/DOC/MAZ/instr_diag_yamz5340-536.pdf#page=9"
    fun note(plan:MiniDriverPlan):String? {
        val v=plan.truck ?: return null
        val engine=plan.primary.singleOrNull() as? MiniDriverStep.Engine
        if(engine!=null) MiniObdApplications.find(v)?.sourcePage?.let { page ->
            return "OBD2 Protocols List, с. $page. CAN ${engine.profile.expected} (биты идентификатора и кбит/с). Только общая диагностика двигателя. Сверьте 6/14 по схеме машины и прямой кабель. Ответ блока на машине не проверен.\nhttps://www.obdadvisor.com/wp-content/uploads/2022/07/OBD2-Protocols-List-Suggested-By-Manufacturers.pdf#page=$page"
        }
        if(engine!=null && (engine.profile==MiniObdVehicle.DAILY_HPI_07 || engine.profile==MiniObdVehicle.DAILY_12)){
            val mode=if(engine.profile==MiniObdVehicle.DAILY_HPI_07)"2.3 HPi 116 л.с., 2007 · CAN 29 бит, скорость не указана."
                else "110 л.с., 2012 · CAN 29 бит, 250 кбит/с."
            return "IVECO Daily · "+mode+" Таблица совместимости OBD не подтверждает разводку конкретного автомобиля или доступ к ABS.\nhttps://www.obdadvisor.com/wp-content/uploads/2022/07/OBD2-Protocols-List-Suggested-By-Manufacturers.pdf#page=86"
        }
        if(MiniDriverStep.Scania in plan.primary)
            return "Scania · на специальном переходнике AutoPi CAN 5H/9L выведен на 6H/14L. Это пример для J1939. Для фирменного опроса S6 проверьте отдельную схему кабеля CDP+. Скорость по этому описанию не установлена.\nhttps://docs.autopi.io/hardware/accessories/scania-16pin-j1939-obd2/"
        val step=plan.steps(true).filterIsInstance<MiniDriverStep.Network>().singleOrNull() ?: return null
        return when {
            step.scope=="MAN_X200_J1939_614_250" && MiniIncompleteProfiles.exact(v)?.base in setOf("TGA","TGL","TGM") ->
                "MAN T69, с. 2-34–2-36. X200 HD-OBD, 16 контактов. CAN H 6 (провод 186), CAN L 14 (185). "+
                (if(v.model.startsWith("TGA"))"На TGA проверьте тип колодки у центральной электрики или под подстаканником пассажира. "
                 else "Под крышкой ниже подстаканника со стороны пассажира. ")+
                "Для 12 контактов не подходит. Подтвердите J1939 250 кбит/с по схеме шасси. Доступность DM1/DM2 зависит от блока.\nhttps://pdfcoffee.com/ac-system-man-tga-tgm-2-pdf-free.html"
            step.scope=="MAN_X200_J1939_614_250" -> "MAN TGS/TGX · T160, с. 51. X200 на 16 контактов, HD-OBD 6H/14L, линия связи на 3. Схема не подтверждает скорость 250 кбит/с и доступ к DM1. Для старого разъёма на 12 контактов не применять.\nhttps://pdfcoffee.com/man-edc-pdf-free.html\nhttps://pinoutguide.com/CarElectronics/MAN_HD-OBD_diagnostic_con_pinout.shtml"
            plan.x3000 -> "Полевой отчёт по X3000 2023 с EDC17CV44 указывает пару 1/9. Скорость, полярность и ответ J1939 для выбранного шасси не подтверждены. Не перебирайте скорости и не меняйте проводку.\nhttps://pikabu.ru/story/shakman_x3000_2023_ne_zavoditsya_12983023"
            step.scope=="SHACMAN_X6" -> "Shacman X6000, схема I.3, с. 5. "+
                when(step.route){
                    CdpJ1939Route.CAN_6_14_500 -> "Шлюз 6/14, 500 кбит/с."
                    CdpJ1939Route.CAN_3_11_500 -> "КПП 3/11, 500 кбит/с."
                    CdpJ1939Route.CAN_6_14_250 -> "Cummins 2/10, 250 кбит/с на машине. Проверьте переходник."
                    else -> return null
                }+" Доступ к DM1 через эту сеть не установлен.\nhttps://shacmanafrica.co.za/wp-content/uploads/2025/02/1.X6000-Basic-Electrical-Harness-positions.pdf#page=5"
            plan.international!=null -> "Navistar IK0800351 и IK0800445. Проверьте заводской код и обе пары зелёной колодки. C/D 500, H/J 250 кбит/с. Разводка переходника CDP+ проверяется отдельно.\nhttps://static.nhtsa.gov/odi/tsbs/2019/MC-10162034-0001.pdf#page=2\nhttps://static.nhtsa.gov/odi/tsbs/2017/MC-10130827-9999.pdf#page=3"
            step.scope=="CASCADIA" -> "DTNA TS 1033683. На C/D встречаются J1939 Open 250 и H1939 500 кбит/с. Выбирать по схеме шасси.\nhttps://static.nhtsa.gov/odi/tsbs/2018/MC-10151506-9999.pdf#page=8"
            step.scope=="CM2150C_TYPE1" -> "КамАЗ CM2150C · руководство АВТОАС-КАРГО, с. 11. Подтверждены J1939 и девятиконтактная колодка. Проверьте тип колодки, скорость и кабель CDP+.\nhttps://sillan.kz/upload/iblock/27b/ay6cbfhcnwt0e4t12v906vazfzkg30h8.pdf#page=11"
            step.scope=="YMZ530_DLC" || MiniAdditionalJ1939.ural(v) -> yamz
            MiniAdditionalJ1939.gazel(v) -> "ГАЗель NEXT ISF 2.8 · руководство описывает J1939 с INLINE 6. Скорость, колодка и работа через CDP+ требуют сверки.\nhttps://gazel-rukovodstvo.ru/next/g111.html"
            MiniNinePinRead.secondary(v,false)!=null -> "PACCAR Type II, США и Канада. В руководствах 2017 года C/D — OBD CAN 500, F/G — Vehicle CAN 250 кбит/с. Сверьте архитектуру, год двигателя и разводку кабеля.\n"+
                if(v.make=="Kenworth")"https://www.kenworth.com/media/1gznmubb/kenworth-t680-t880-body-builder-manual-2017.pdf#page=174"
                else "https://www.peterbilt.com/static-assets/documents/resources/peterbilt_heavy_duty_body_builder_manual_2017.pdf#page=184"
            v.make=="Volvo" && v.model.endsWith("VECU5 · OBD13 напрямую") && step.route==MiniDocumentedRoute.VN5.line ->
                "Volvo VECU5 · USA179994963, с. 42 и 61. J1939-15 на 3H/11L, 250 кбит/с. Таблица адресов не гарантирует ответ каждого блока.\nhttps://www.volvotrucks.us/media/vtna/files/shared/body-builder/manuals/2024/volvo-section3-vecu5-final.pdf#page=42\nhttps://doi.org/10.4271/J1939/15_201812"
            else -> null
        }
    }
}
