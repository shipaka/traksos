package ru.traksos.minidiagnostic

/**
 * Sinotruk EOL, slides 2–4. https://ppt-online.org/1695574
 * 18DA03F0: 03 19 02 08 ...; 18DAF003: 10 1B 59 02 7F ...; FC on request ID.
 * The example shows an ISO-TP exchange, not a CDP+ command. The 11-bit
 * cyclic traffic on CAN2 is not an ECU response. Verify the selected line
 * on the actual vehicle. No implied route via the ordinary OBD socket.
 */
internal object MiniUdsTraxon {
    const val opening="*668_1_500_18DA03F0_18DAF003_000_0_19_02_08#"
    val group by lazy {
        MiniUdsGroup("SINOTRUK_TRAXON","Sinotruk · ZF TraXon · HTEA1 / HTEA2 · CAN2",
            "Сверьте шильдик ZF TraXon и архитектуру HTEA1 или HTEA2. Для SITRAK C7H только MC13.48-50 с этой коробкой. "+
            "Исключить МКПП, HW и другие AMT. Только отдельная диагностическая линия КПП на 500 кбит/с. На HTEA2 ищите разъём AMT у предохранителей. "+
            "На HTEA1 — у селектора либо за решёткой. Сверьте схему коробки и сервисного переходника на 6/14 CDP+. "+
            "На разъёме КПП CAN2 — 17 H и 19 L. Обычный OBD и P-CAN здесь не используются. "+
            "Выбирайте только при поддержке 29-битной диагностики на этой линии. "+
            "В примере EOL показан запрос подтверждённых ошибок 19 02 08. Линия для примера не указана, обмен CDP+ пробный.",
            listOf(MiniUdsTarget("03","КПП ZF TraXon · только подтверждённые ошибки","F0")))
    }

    fun parse(raw:String):MercedesCanOem.Table? {
        // Generic UDS validation handles complete canonical decimal bytes,
        // status availability, 24-bit DTC uniqueness and whole record count.
        val table=MercedesCanOem.parseList(raw) ?: return null
        if((table.mask.toInt(16) and 8)==0)return null
        val bytes=raw.drop(1).split(' ')
        for(i in 3 until bytes.size step 4){
            if((bytes[i+3].toInt() and 8)==0)return null
            if((bytes[i]=="0" || bytes[i]=="255") && bytes[i+1]==bytes[i] && bytes[i+2]==bytes[i])return null
        }
        return table
    }
}
