package ru.traksos.minidiagnostic

import ru.traksos.minidiagnostic.MiniProfileIndex.Variant

/** Searchable manual evidence only. No transport defaults or outgoing frames. */
internal object MiniProfileCrosscheck {
    // CN111984304B, tables 1 and 2, original PDF pp.7–8. Paragraph 56
    // disagrees with table 2 on ACM. Neither establishes the CDP setup.
    // https://patents.google.com/patent/CN111984304B/zh
    // https://cargeek.live/docs/Volvo_FH_Wiring_Diagram.pdf#page=109
    // https://www.volvotrucks.us/media/vtna/files/shared/body-builder/wiring-diagrams/22622040031w.pdf#page=90
    private fun volvo(v:Variant):String {
        val example="Пример Volvo · CN111984304B, таблицы 1 и 2. Общий ID 1F41FFF2. Запрос идентификации 22 F1 81, ответ 62 F1 81. "
        return when(v.key){
            "1F40F210" -> example+"Двигатель · в таблице 1F4110F2 → 1F40F210. Исполнение D8K и открытие CDP+ этим примером не подтверждены."
            "1F40F211" -> example+"Нейтрализация · для ответа 1F40F211 в таблице указан 1F4011F2, в п. 56 указан 1F4111F2. Расхождение. Нужна запись с машины."
            "1F40F250" -> "DACU · блок помощи водителю. На схеме FH обозначен A26."
            "1F40F251" -> "LPOS · датчик положения в полосе и обнаружения объектов. На схеме Volvo NA обозначен A176."
            "1F40F252" -> "FLS · передний датчик обнаружения объектов. На схеме FH обозначен B238."
            else -> return ""
        }+if(v.key in setOf("1F40F250","1F40F251","1F40F252"))
            " Обозначение для поиска по схеме. Привязка этого ID к разъёму не проверена." else ""
    }

    // https://actia.cz/data/docs-diag/truck-system-list-a-2012-en.pdf#page=77
    // https://www.actia.cz/data/docs-diag/truck-system-list-a-2013-en.pdf#page=89
    private val families=mapOf(
        "8hdman_ebs5" to "TGS / TGX · EBS 5 · тормозная система",
        "9hdmanecas2wabco_tgx_1" to "TGX · ECAS CAN2 · подвеска, вариант K-line",
        "9hdmanecas2wabco_tgxcan_1" to "TGX · ECAS CAN2 · подвеска, вариант CAN",
        "8hdmanptm5_1" to "TGX · PTM · управление силовым агрегатом",
        "9hdmanptm_1" to "TGX · PTM · управление силовым агрегатом",
        "9hdmanadbluev28bosch_1" to "TGX · SCR AdBlue · нейтрализация",
        "9hdmanedc7_6cyl_tgx_1" to "TGX · EDC 7 · управление дизелем",
        "9hdmanedc7c32v35v8_1" to "TGS / TGX · семейство EDC 7 · управление дизелем",
        "9hdmanbhtc_tgx_1" to "TGX · BHTC · климат кабины",
        "9hdmanffr_step11_tgx_1" to "TGX · FFR · управление автомобилем",
        "9hdmanzbr2_tgx_1" to "TGX · ZBR · центральная электроника",
        "9hdmantuer_trw_tgx_1" to "TGX · DM TRW · дверь",
        "9hdman_tbm2_1" to "TBM · телематика",
        "9hdmanlgs_can_1" to "LGS · контроль полосы",
        "8hdmanlgs_euro6_1" to "LGS · контроль полосы",
        "8hdzf_astronic2_man" to "TGX · КПП ZF AS Tronic",
        "9hdzf_astronic2_man" to "TGX · КПП ZF AS Tronic"
    )
    fun note(v:Variant):String {
        if(v.excluded)return ""
        if(v.make=="Volvo")return volvo(v)
        if(v.make!="MAN" && v.make!="ZF")return ""
        val info=families[v.name] ?:return ""
        return "MAN · $info. ACTIA 2012–2013 подтверждает семейство. Версию блока, линию и команду сверить отдельно."
    }
}
