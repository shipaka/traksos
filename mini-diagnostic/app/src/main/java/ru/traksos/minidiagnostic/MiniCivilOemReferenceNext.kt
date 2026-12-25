package ru.traksos.minidiagnostic

/** Source-only connector evidence. No route, year eligibility, or transport is changed. */
internal object MiniCivilOemReferenceNext {
    private fun e(make: String, models: List<String>, period: String, configuration: String,
                  finding: String, limitation: String, vararg sources: String) =
        MiniJ1939CivilReference.Evidence(make, models, period, configuration, finding, limitation, sources.toList())

    val entries = listOf(
        e("МАЗ", listOf("4371","4371W1"), "Схема 4371W1-3800060-000 Э3, не MY",
            "Только 4371W1 с Cummins ISF3.8 и кабиной нового образца по этой схеме",
            "Заводская схема МАЗ содержит диагностический XS636 с CAN H/L и отдельными ISO/K-line цепями.",
            "Не подтверждены скорость и SAE DM1/DM2; не переносить проводку на 4371W2 и остальные варианты 4371 без схемы.",
            "https://yug.maz-rus.com/upload/iblock/9d8/9drrjezvllaa8bcq999sbdaent39nuwu.pdf#page=1"),
        e("МАЗ", listOf("4570","4570W1"), "Схема 4570W1-3800060-000 Э3, не MY",
            "Только 4570W1 с Cummins ISF3.8 и серийной кабиной по этой схеме",
            "Отдельный заводской чертёж диагностического XS636 для серийной кабины; на нём CAN H/L и отдельные ISO линии.",
            "Скорость, SAE DM1/DM2 и применимость к другим 4570 не установлены; не подменять схемой 4371W1.",
            "https://yug.maz-rus.com/upload/iblock/153/z0p4z73fjbdmx5rr4cp788l2w0qo6sni.pdf#page=1"),
        e("МАЗ", listOf("5440","5440А8","5440A8"), "Схема 5440А8-3800060 Э3, не MY",
            "Гражданский 5440А8, новая кабина, ЯМЗ-6561/6581, ЭБУ М230 по схеме МАЗ",
            "Диагностический XS636: CAN H6/L14, EDC и ABS/ASR K-line отдельно.",
            "Скорость и SAE DM1/DM2 внешнего DLC не установлены; не переносить М230 на M240 или всю серию 5440.",
            "https://yug.maz-rus.com/upload/iblock/39e/eehccyx296fe2lfg7b487k9xx6bw5ueu.pdf#page=1"),
        e("МАЗ", listOf("6430","643069"), "Схемы 643069-3800060-000 и -010 Э3, не MY",
            "Только гражданский 643069 с MAN D0836, новая кабина; две версии с круиз-контролем и без",
            "Оба заводских чертежа показывают XS636 с отдельными ISO и CAN H/L цепями. Варианты жгутов не одинаковы.",
            "Скорость, SAE DM1/DM2 не установлены; не применять ко всем 6430, и не переносить данные на другие двигатели.",
            "https://yug.maz-rus.com/upload/iblock/e2b/fv8obi08e7tekz31pi2dacqr9krz00om.pdf#page=1",
            "https://yug.maz-rus.com/upload/iblock/de6/65xl118fzszy3ij4o3lkrjrcim3y5sm0.pdf#page=1"),
        e("МАЗ", listOf("5440","5440Е9","5440E9"), "Схема 5440Е9-3800060-010 Э3, листы 1–3, не MY",
            "Гражданский 5440Е9 с Daimler OM501, новая кабина, FR/MR и SCR",
            "Заводские листы разделяют CAN и MCAN на FR, отдельный K-DIAG/Diag, CAN блока SCR A95. Это разные цепи, а не одна универсальная линия.",
            "Точные контакты внешнего DLC, скорость и SAE DM1/DM2 не установлены; P/N жгута важен, не переносить на OM457/ЯМЗ.",
            "https://yug.maz-rus.com/upload/iblock/7ca/srxju43mulaxslvnod23g3kpanqi5efb.pdf"),
        e("ГАЗ", listOf("ГАЗель NN"), "Две схемы опубликованы клубом 01.11.2024, листы 10 и 13; не MY",
            "Гражданская ГАЗель NN, борт/фургон, только показанная архитектура Euro-5; происхождение чертежа OEM независимо не установлено",
            "OBD-II: H6/L14 Diagnostic, H2/L10 POWERTRAIN, H3/L11 Engineering, H12/L13 Euro-6 (в таблице, не подтверждение комплектации). Лист 10 ECU X1:14 H/15 L через XP6:12/13 POWERTRAIN; ABS pin7 отдельно.",
            "Скорость и SAE DM1/DM2 не установлены; Euro-6 обозначение не доказывает наличие данной сети в Euro-5. Не переносить на весь NN, G21, NEXT, Соболь или пассажирские исполнения.",
            "https://www.sobolnnclub.ru/sites/default/files/docs/%D0%90%D0%BC_GAZelle_NN_bort.pdf#page=13",
            "https://www.sobolnnclub.ru/sites/default/files/docs/%D0%90%D0%BC_GAZelle_NN_furgon.pdf#page=13")
    )
}
