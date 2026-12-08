package ru.traksos.minidiagnostic

// Original editorial triage for existing literal DTCs. No extrapolation to other
// families, voltage variants, missing SIDs, or physical vehicle fitments.
internal object MiniChassisRepair {
    private val mbsp = MiniRepairMaterial("MM1719 (08-18), стр. 27",
        "https://www.wabco-customercentre.com/catalog/docs/mm1719_en.pdf#page=31")
    private val ecas = MiniRepairMaterial("MM1315, раздел 4.3, стр. 21, 12 В",
        "https://www.wabco-customercentre.com/catalog/docs/mm1315_web.pdf#page=21")
    private val knorr = MiniRepairMaterial("MAN EBS 5 — вторичный справочник техцентра",
        TruckVendorFamily.MAN_KNORR_EBS5.source)
    private const val safe = "При предупреждении о неисправности тормозов или подвески прекратить эксплуатацию до оценки специалистом. Зафиксировать машину; исключить самопроизвольное опускание подвески. Не активировать клапаны и не отключать защитные функции."
    private const val electrical = "Целостность и изоляцию проверяет специалист на обесточенном, изолированном жгуте по подтверждённой схеме; не подавать внешнее питание на контакты ЭБУ."
    fun lookup(row: TruckVendorDtc): MiniRepairReference? {
        // Require an existing exact tuple, including SID. Do not accept fabricated rows.
        val known = TruckVendorDtcCatalog.lookup(row.family,row.spn,row.fmi,row.sid) ?: return null
        if(known != row) return null
        return when(row.family) {
            TruckVendorFamily.WABCO_MBSP -> mbsp(row)
            TruckVendorFamily.WABCO_OPTIRIDE_12V -> ecas(row)
            TruckVendorFamily.MAN_KNORR_EBS5 -> knorr(row)
            else -> null
        }
    }
    private fun mbsp(row: TruckVendorDtc): MiniRepairReference? {
        if(row.sid != null) return null
        val location = when(row.spn) {
            799 -> if(row.fmi==5) "Клапан ABS промежуточной оси слева" else return null
            800 -> if(row.fmi in setOf(3,4,5)) "Клапан ABS промежуточной оси справа" else return null
            801 -> if(row.fmi in setOf(3,4,5)) "Реле управления тормозом-замедлителем" else return null
            else -> return null
        }
        val focus = when(row.fmi) {
            3 -> "Искать связь цепи с плюсовым проводом: повреждение изоляции, влага в разъёмах, перетирание соседних жил."
            4 -> "Разделить жгут и исполнительный элемент; проверить возможное замыкание на массу или внутреннее замыкание компонента."
            5 -> "Подтвердить наличие элемента в комплектации без изменения параметров; локализовать обрыв между выходом ЭБУ, разъёмом и исполнительным элементом."
            else -> return null
        }
        val context = if(row.spn==801) "Отдельно определить цепь управления реле, не силовую цепь замедлителя."
            else "Сверить канал и фактическую промежуточную ось; не принимать его за универсальный номер колеса."
        return MiniRepairReference("WABCO mBSP ABS/ESC, MM1719 (08-18), 12 В. Применимость по маркировке; не TEBS.",
            location,listOf("Сохранить код и связанные ошибки.",context,focus,electrical,safe),
            emptyList(),null,listOf(mbsp),true)
    }
    private fun ecas(row: TruckVendorDtc): MiniRepairReference? {
        if(row.spn!=274430 || row.sid!=254 || row.fmi !in setOf(2,11,12)) return null
        return MiniRepairReference("OptiRide ECAS-CAN2, MM1315, раздел 4.3, только 12 В. Не применять на 24 В.",
            "Контроллер пневмоподвески, разъём X1",
            listOf("Сохранить код, идентификатор ЭБУ и состояние подвески.",
                "Проверить питание и массу блока до вывода о его внутренней неисправности.",
                "Осмотреть соединения питания и массы, передать результаты измерений специалисту.",
                "Контакты сверять по схеме именно установленного блока; сопротивление измерять только после подтверждения отсутствия напряжения.",safe),
            listOf("X1/10 относительно X1/12 при включённом зажигании: 9–16 В DC.",
                "X1/12 относительно массы шасси при выключенном зажигании: менее 2 Ом; цепь должна быть обесточена."),
            "X1/10 — питание, X1/12 — масса по MM1315. Другие контакты не установлены здесь.",
            listOf(ecas),true)
    }
    private fun knorr(row: TruckVendorDtc): MiniRepairReference? {
        if(row.sid!=null || row.spn !in setOf(932,933) || row.fmi !in setOf(5,6,7,10)) return null
        val side=if(row.spn==932) "левый" else "правый"
        // This OEM-specific FMI table is intentionally not the generic SAE FMI table.
        val focus=when(row.fmi) {
            5 -> "Проверить изоляцию соответствующей цепи от массы."
            6 -> "Проверить изоляцию соответствующей цепи от плюсового питания."
            7 -> "Проверить взаимное замыкание проводов и состояние изоляции."
            10 -> "Проверить непрерывность линии и контакты разъёмов."
            else -> return null
        }
        return MiniRepairReference("MAN / Knorr EBS 5: вторичный источник, точная ревизия и заводская схема обязательны.",
            "Впускной клапан регулировки давления, "+side,
            listOf("Сохранить код и связанные ошибки EBS.",
                "Определить соответствующий модулятор и цепь от EBS A402 по схеме установленной системы.",
                focus,electrical,"Не заменять модулятор или ЭБУ только по коду.",safe),
            emptyList(),null,listOf(knorr),false)
    }
}
