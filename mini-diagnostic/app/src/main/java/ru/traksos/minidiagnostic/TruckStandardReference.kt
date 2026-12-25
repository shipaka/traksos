package ru.traksos.minidiagnostic

// Standard field labels, not manufacturer-specific DTC diagnoses or repair advice.
object TruckStandardReference {
    private val shared = mapOf(
        0 to "Значение выше рабочего диапазона",
        1 to "Значение ниже рабочего диапазона",
        2 to "Нестабильные или неверные данные",
        3 to "Повышенное напряжение или замыкание на высокий потенциал",
        4 to "Пониженное напряжение или замыкание на низкий потенциал",
        5 to "Малый ток или обрыв цепи",
        6 to "Повышенный ток или замыкание на массу",
        7 to "Неверная реакция механической системы",
        8 to "Нештатная частота или длительность импульса",
        9 to "Нештатная периодичность обновления данных",
        10 to "Нештатная скорость изменения значения",
        11 to "Причина отказа не определена",
        12 to "Неисправность электронного узла",
        13 to "Нарушена калибровка",
        14 to "Требуются специальные указания производителя"
    )
    private val modern = mapOf(
        0 to "Значение выше нормы, наибольшая степень",
        1 to "Значение ниже нормы, наибольшая степень",
        15 to "Значение выше нормы, малая степень",
        16 to "Значение выше нормы, средняя степень",
        17 to "Значение ниже нормы, малая степень",
        18 to "Значение ниже нормы, средняя степень",
        19 to "Ошибка полученных сетевых данных",
        31 to "Условие неисправности присутствует; подробности не заданы"
    )
    // FMI 20/21 differ by revision in sources; no mapping until version is known.
    fun j1939Fmi(n: Int): String? = modern[n] ?: shared[n]
    // 15 is reserved in the legacy reference. Avoid importing modern severity.
    fun j1587Fmi(n: Int): String? = if(n == 8) "Нештатная частота" else if(n == 10) null else shared[n]

    private val spnLabels = mapOf(
        84 to "Скорость движения по колёсам",
        91 to "Положение педали акселератора 1",
        94 to "Давление подачи топлива",
        97 to "Наличие воды в топливе",
        98 to "Уровень моторного масла",
        100 to "Давление моторного масла",
        102 to "Давление во впускном коллекторе 1",
        103 to "Частота вращения турбокомпрессора 1",
        105 to "Температура во впускном коллекторе 1",
        108 to "Атмосферное давление",
        110 to "Температура охлаждающей жидкости",
        111 to "Уровень охлаждающей жидкости",
        153 to "Давление в картере (повышенная точность)",
        158 to "Напряжение питания через замок зажигания",
        171 to "Температура окружающего воздуха",
        173 to "Температура отработавших газов",
        175 to "Температура моторного масла 1",
        177 to "Температура масла трансмиссии",
        190 to "Частота вращения двигателя",
        245 to "Общий пробег",
        411 to "Перепад давления EGR",
        412 to "Температура EGR",
        628 to "Память программы",
        629 to "Электронный блок управления 1",
        630 to "Память калибровок",
        636 to "Датчик положения распредвала",
        637 to "Датчик положения коленвала",
        639 to "Канал связи SAE J1939 1",
        651 to "Форсунка цилиндра 1",
        652 to "Форсунка цилиндра 2",
        653 to "Форсунка цилиндра 3",
        654 to "Форсунка цилиндра 4",
        655 to "Форсунка цилиндра 5",
        656 to "Форсунка цилиндра 6",
        677 to "Реле стартера",
        1761 to "Уровень реагента AdBlue (DEF)",
        3031 to "Температура реагента AdBlue (DEF)",
        3216 to "NOx на входе системы нейтрализации"
    )
    internal fun hasBaseSpn(n: Int) = n in spnLabels
    // Explicit reference for every valid five-bit FMI. Older tables reserve 20/21.
    enum class FmiStatus { DEFINED, REVISION_DEPENDENT, RESERVED }
    data class FmiReference(val label: String, val status: FmiStatus)
    fun fmiReference(n: Int): FmiReference? = when(n) {
        20 -> FmiReference("Смещение данных вверх (в редакциях с назначенным FMI 20)", FmiStatus.REVISION_DEPENDENT)
        21 -> FmiReference("Смещение данных вниз (в редакциях с назначенным FMI 21)", FmiStatus.REVISION_DEPENDENT)
        in 22..30 -> FmiReference("Зарезервировано SAE; вид отказа не определён", FmiStatus.RESERVED)
        else -> j1939Fmi(n)?.let { FmiReference(it, FmiStatus.DEFINED) }
    }
    // Rendering is not confirmed interpretation: keep unversioned j1939Fmi unchanged.
    fun j1939FmiDisplay(n: Int): String? = fmiReference(n)?.let { ref ->
        when(ref.status) {
            FmiStatus.REVISION_DEPENDENT -> ref.label +
                "; редакция SAE для ЭБУ неизвестна, характер неисправности не расшифрован"
            FmiStatus.RESERVED, FmiStatus.DEFINED -> ref.label
        }
    }
    // SAE J1939-73 Sep 2006 Appendix A.1.2.21–24 (UNECE WP29-140-06e p127).
    // For unspecified and older versions use j1939Fmi; never apply to J1587.
    fun spn(n: Int): String? = spnLabels[n] ?: TruckSpnExtension.find(n)?.label
}
