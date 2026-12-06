package ru.traksos.minidiagnostic

// Selected factual code identifiers from public secondary references, not wire-decoding tables.
internal object MercedesWave2Reference {
    private fun rows(family:BulletinFamily, source:String, raw:String):List<TruckBulletinCode> =
        raw.trim().lines().map { line ->
            val (code, description)=line.split("|",limit=2)
            require(code.matches(if(family.name.startsWith("MB_MP4_")) Regex("[0-9A-F]{6}") else Regex("[0-9]{4}")))
            TruckBulletinCode(family,code,description,source)
        }
    val entries:List<TruckBulletinCode> =
        rows(BulletinFamily.MB_LEGACY_NR,"https://procarmanuals.com/mercedes-trucks-nr-fault-codes", """
0160|CAN: отключение шины
0161|CAN: потеря обмена
0162|CAN: нет скорости автомобиля
0163|CAN: нет сигнала рабочего тормоза
0164|CAN: нет оборотов двигателя
0165|CAN: нет давления контура 1
0166|CAN: нет давления контура 2
1014|Калибровка датчиков высоты: контрольная сумма
1015|Калибровка датчиков давления: контрольная сумма
1016|Калибровка нагрузки осей: контрольная сумма
1101|Клемма 30: перенапряжение
1102|Клемма 30: низкое напряжение
1301|Клемма 15: перенапряжение
1302|Клемма 15: низкое напряжение
2030|Пульт: обрыв линии данных
2031|Пульт: данные, КЗ на массу
2032|Пульт: данные, КЗ на плюс
3020|Клапан наполнения 3/2: обрыв
3021|Клапан наполнения 3/2: КЗ на массу
3022|Клапан наполнения 3/2: КЗ на плюс
4040|Датчик высоты ведущей оси слева: обрыв
4041|Датчик высоты ведущей оси слева: КЗ на массу
4042|Датчик высоты ведущей оси слева: КЗ на плюс
4043|Датчик высоты ведущей оси слева: сопротивление обмотки вне нормы
4140|Датчик высоты ведущей оси справа: обрыв
4141|Датчик высоты ведущей оси справа: КЗ на массу
4142|Датчик высоты ведущей оси справа: КЗ на плюс
4143|Датчик высоты ведущей оси справа: сопротивление обмотки вне нормы
4240|Датчик высоты передней оси: обрыв
4241|Датчик высоты передней оси: КЗ на массу
4242|Датчик высоты передней оси: КЗ на плюс
4243|Датчик высоты передней оси: сопротивление обмотки вне нормы
5040|Датчик давления ведущей оси слева: обрыв
5140|Датчик давления ведущей оси справа: обрыв
5240|Датчик давления передней оси: обрыв
5340|Питание датчиков давления: обрыв
""") +
        rows(BulletinFamily.MB_MP4_MCM,"https://asesor.kaufmann.cl/uploads/multimedium/name/20570/MANUAL_CODIGOS_DE_FALLA_AROCS_EURO_5.pdf#page=18", """
2F0405|Y616 муфта вентилятора: обрыв
""") +
        rows(BulletinFamily.MB_MP4_MCM,"https://asesor.kaufmann.cl/uploads/multimedium/name/20570/MANUAL_CODIGOS_DE_FALLA_AROCS_EURO_5.pdf#page=19", """
35040E|Чрезмерные утечки в контуре регулирования высокого давления
""") +
        rows(BulletinFamily.MB_MP4_MCM,"https://asesor.kaufmann.cl/uploads/multimedium/name/20570/MANUAL_CODIGOS_DE_FALLA_AROCS_EURO_5.pdf#page=21", """
660012|Давление наддува ниже допуска
""") +
        rows(BulletinFamily.MB_MP4_ACM,"https://xn--90abj1cm2d.xn--p1ai/kody-oshibok/mercedes-actros-mp4/", """
A11A01|Малый расчётный остаток времени до исчерпания AdBlue
041103|Нагрев всасывающей линии AdBlue R7: КЗ на плюс
051103|Нагрев напорной линии AdBlue R8: КЗ на плюс
061103|Нагрев обратной линии AdBlue R6: КЗ на плюс
081103|Датчик температуры перед SCR: высокий сигнал
0B1100|Перегрев выхлопа после SCR
0B1103|Датчик температуры после SCR: высокий сигнал
0C1101|NOx после SCR: высокое содержание
0F0E03|Общее питание нагревателей AdBlue: КЗ
15151F|DPF: избыточная частота регенерации
161102|Обороты насоса AdBlue: недостоверны
190E03|Датчик давления перед DOC: высокий сигнал
191100|SCR: эффективность недостаточна
1A0E00|Противодавление после DPF: повышено
1A0E03|Датчик давления после DPF: высокий сигнал
230D07|Клапан подогрева бака AdBlue ОЖ: застрял закрытым
240D12|AdBlue: качество недостаточно
""") +
        rows(BulletinFamily.MB_MP4_EBS,"https://xn--90abj1cm2d.xn--p1ai/kody-oshibok/mercedes-actros-mp4/", """
170305|Датчик скорости колеса задней оси слева: обрыв
180305|Датчик скорости колеса задней оси справа: обрыв
""") +
        rows(BulletinFamily.MB_MP4_CGW,"https://xn--90abj1cm2d.xn--p1ai/kody-oshibok/mercedes-actros-mp4/", """
CEFFFF|CAN: тахограф недоступен
""") +
        rows(BulletinFamily.MB_MP4_CLCS,"https://xn--90abj1cm2d.xn--p1ai/kody-oshibok/mercedes-actros-mp4/", """
34F3E1|Клапан опускания третьей оси: неисправность
""") +
        rows(BulletinFamily.MB_LEGACY_PSM,"https://procarmanuals.com/mercedes-trucks-psm-fault-codes/", """
1102|Клемма 30: обрыв либо низкое напряжение
1202|Клемма 15: низкое напряжение
2020|Цифровой выход 1: КЗ на массу
2021|Цифровой выход 1: обрыв или КЗ на плюс
2120|Цифровой выход 2: КЗ на массу
2121|Цифровой выход 2: обрыв или КЗ на плюс
2220|Цифровой выход 3: КЗ на массу
2221|Цифровой выход 3: обрыв или КЗ на плюс
2222|Цифровой выход 3: недостоверное управление клапаном
2320|Цифровой выход 4: КЗ на массу
2321|Цифровой выход 4: обрыв или КЗ на плюс
""") +
        rows(BulletinFamily.MB_LEGACY_FR,"https://truckmanualshub.com/mercedes-trucks-fr-fault-codes-list/", """
0117|CAN: отсутствует сообщение WSK или измеренное значение недостоверно
0416|HS-CAN: прекращение обмена; единица длительности в переводах противоречива
0584|Функция KR: ограничена
2927|Орган управления GS: заедание
2928|Орган управления GS: неисправность
""") +
        rows(BulletinFamily.MB_LEGACY_BS,"https://procarmanuals.com/mercedes-trucks-bs-fault-codes-list", """
4044|Датчик скорости колеса (переднее правое): межвитковое КЗ
4144|Датчик скорости колеса (переднее левое): межвитковое КЗ
4244|Датчик скорости колеса (заднее правое): межвитковое КЗ
4344|Датчик скорости колеса (заднее левое): межвитковое КЗ
""") +
        rows(BulletinFamily.MB_LEGACY_MR,"https://truckmanualshub.com/mercedes-trucks-mr-fault-codes-list/", """
0100|CAN-H связи FR: неисправность
4239|Группа датчиков 1 MR: КЗ
4240|Группа датчиков 2 MR: КЗ
4241|Группа датчиков 1 SCR: КЗ
4242|Группа датчиков 2 SCR: КЗ
4243|Группа датчиков 3 SCR: КЗ
""")
}
