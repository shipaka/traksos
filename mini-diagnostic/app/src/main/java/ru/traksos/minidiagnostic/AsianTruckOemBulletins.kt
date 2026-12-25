package ru.traksos.minidiagnostic

// Independently selected factual identifiers from individual manufacturer service
// bulletins hosted by NHTSA. Own brief Russian descriptions, no repair instructions,
// copyrighted document/table, screenshots or complete OEM dictionary reproduced.
// Joint service observations are explicitly labelled, not exact individual DTC meanings.
internal object AsianTruckOemBulletins {
    private const val NHTSA="https://static.nhtsa.gov/odi/tsbs/"
    private fun refs(f:BulletinFamily,src:String,description:String,vararg codes:Int)=codes.map{
        TruckBulletinCode(f,"FC $it",description,NHTSA+src)
    }
    private fun one(f:BulletinFamily,src:String,code:String,description:String)=
        TruckBulletinCode(f,code,description,NHTSA+src)
    private val injectorFc=listOf(322,331,324,332,323,325)
    val vendorEntries=injectorFc.mapIndexed { i,fc ->
        TruckVendorDtc(TruckVendorFamily.CUMMINS_B67_INJECTOR_IK1201447,651+i,5,null,
            "FC $fc: Форсунка цилиндра ${i+1} — малый ток цепи или обрыв.")
    }

    val entries:List<TruckBulletinCode> =
        injectorFc.mapIndexed { i,fc ->
            one(BulletinFamily.CUMMINS_B67_INJECTOR_IK1201447,
                "2020/MC-10174782-0001.pdf#page="+if(i==5)"2" else "1",
                "FC $fc","Цепь форсунки цилиндра ${i+1}: недостаточный ток или обрыв; SPN ${651+i}, FMI 5.")
        } +
        refs(BulletinFamily.CUMMINS_B67_ISB67_BREATHER_TSB140017,"2022/MC-10210303-9999.pdf#page=1",
            "Высокое давление в картере: TSB описывает замерзание вентиляции при низкой температуре; уровень тяжести конкретного FC не установлен.",555,556) +
        refs(BulletinFamily.CUMMINS_F38_B67_L9_DEF_TSB170054,"2021/MC-10193400-9999.pdf#page=1",
            "Связанный код TSB170054: возможное неполное закрытие клапана обогрева бака DEF. Точное значение конкретного FC в этом бюллетене не установлено.",3868,4572,4677) +
        refs(BulletinFamily.CUMMINS_B67_ISB67_INJECTOR_TSB160006,"2021/MC-10198314-9999.pdf#page=1",
            "Общий уход параметров подачи нескольких форсунок; отдельный неисправный цилиндр по этому FC не определяется.",4713) +
        refs(BulletinFamily.CUMMINS_B67_L9_EGR_TSB190181,"2019/MC-10169291-9999.pdf#page=1",
            "Связанный код TSB190181: возможна неправильная ориентация датчика перепада EGR. Индивидуальное значение FC не дано.",3361,3389,3382,3383) +
        refs(BulletinFamily.CUMMINS_B67_AIR_HEATER_TSB210032,"2023/MC-10245663-0001.pdf#page=1",
            "Связанный код сценария трудного пуска при проблеме подогрева впуска. Точное определение конкретного FC сверять по ECM.",383,1654,1655,1656,1657,1658,1659,1718,5895,5896,5897,5898,5899,5911,5914) +
        refs(BulletinFamily.CUMMINS_B67_NOX_TSB240083,"2025/MC-11013813-0001.pdf#page=1",
            "Связанный код: на двигателях этой серии в начале эксплуатации возможен загрязнённый входной NOx и неверный сигнал. Индивидуальная расшифровка FC не дана.",3725,3748,6459,6461) +
        listOf(5895,5896,5897,5898,5899,5911).mapIndexed { i,fc ->
            one(BulletinFamily.CUMMINS_L9_MISFIRE_TSB230065,"2024/MC-11006031-0001.pdf#page=1","FC $fc",
                "Нарушение сгорания в цилиндре ${i+1}; причина не установлена. Бюллетень отдельно отмечает возможность ложного выявления.")
        } +
        refs(BulletinFamily.CUMMINS_L9_MISFIRE_TSB230065,"2024/MC-11006031-0001.pdf#page=1",
            "Нарушение сгорания в нескольких цилиндрах, причина не установлена.",5914) +
        refs(BulletinFamily.CUMMINS_B67_L9_FILTER_TSB210203,"2025/MC-11016610-0001.pdf#page=1",
            "TSB210203: наблюдение преждевременного засорения фильтра перед насосом. Это не полная расшифровка FC.",559) +
        refs(BulletinFamily.CUMMINS_B67_L9_CAL_TSB250204,"2026/MC-11029824-0001.pdf#page=1",
            "TSB250204: код может оставаться активным после устранения причины из-за версии ECM. Точное индивидуальное значение не дано.",3749,6463) +
        listOf(
            one(BulletinFamily.HINO_J08_2013_DEF_TT12002,"2012/MC-10117581-9999.pdf#page=1","P202E",
                "DCU: нештатная работа дозатора DEF. TT 12-002 описывает ложное выявление давления."),
            one(BulletinFamily.HINO_J08_2013_DEF_TT12002,"2012/MC-10117581-9999.pdf#page=1","P204F",
                "ECU: отказ управления SCR, совместный с P202E в TT 12-002; не подтверждает поломку блока."),
            one(BulletinFamily.HINO_J08_2015_ATC_SB14012,"2014/MC-10185594-9999.pdf#page=1","P0421",
                "Снижение эффективности катализатора после турбины; бюллетень также описывает ложную оценку ПО."),
            one(BulletinFamily.HINO_J08_2015_17_FUEL_SB16019,"2016/MC-10117750-9999.pdf#page=1","P0005",
                "Клапан отсечения топлива доочистки не открывается."),
            one(BulletinFamily.HINO_J08_2015_17_FUEL_SB16019,"2016/MC-10117750-9999.pdf#page=1","P20DE",
                "Не соответствует норме показание датчика давления подачи к дозатору."),
            one(BulletinFamily.HINO_J08_2015_17_FUEL_SB16019,"2016/MC-10117750-9999.pdf#page=1","P20DF",
                "Низкий сигнал датчика давления подачи к дозатору."),
            one(BulletinFamily.HINO_J08_2015_16_EGR_SCB00116,"2016/MC-10118081-9999.pdf#page=1","P14BF",
                "Несогласованные показания температурных каналов контроллера клапана EGR."),
            one(BulletinFamily.HINO_J08_2011_21_NOX_NA,"2023/MC-10231440-0001.pdf#page=2","P2201",
                "Недостоверная характеристика входного датчика NOx SCR."),
            one(BulletinFamily.HINO_J08_2011_21_NOX_NA,"2023/MC-10231440-0001.pdf#page=2","P229F",
                "Недостоверная характеристика выходного датчика NOx SCR."),
            one(BulletinFamily.HINO_J08_2011_21_NOX_NA,"2023/MC-10231440-0001.pdf#page=2","P20EE",
                "Снизилась эффективность преобразования NOx в SCR."),
            one(BulletinFamily.HINO_J08_2011_21_NOX_NA,"2023/MC-10231440-0001.pdf#page=2","P2BAE",
                "Нарушено регулирование дозирования DEF по обратной связи."),
            one(BulletinFamily.ISUZU_N_DCU_2011_15_SB14L002A,"2014/SB-10056916-8382.pdf#page=1","U029D",
                "2011–2015: нарушен обмен с первым датчиком NOx."),
            one(BulletinFamily.ISUZU_N_DCU_2011_15_SB14L002A,"2014/SB-10056916-8382.pdf#page=1","U029E",
                "2011–2015: отсутствует связь со вторым датчиком NOx."),
            one(BulletinFamily.ISUZU_N_DCU_2011_15_SB14L002A,"2014/SB-10056916-8382.pdf#page=1","P242B",
                "2012–2015: некорректная характеристика термодатчика выхлопа 3."),
            one(BulletinFamily.ISUZU_N_DCU_2011_15_SB14L002A,"2014/SB-10056916-8382.pdf#page=1","P208E",
                "2012–2015: заклинивание дозатора DEF."),
            one(BulletinFamily.ISUZU_N_DCU_2011_15_SB14L002A,"2014/SB-10056916-8382.pdf#page=1","P1035",
                "2014–2015: второй датчик NOx выдаёт постоянно высокий сигнал."),
            one(BulletinFamily.ISUZU_N_DCU_2011_15_SB14L002A,"2014/SB-10056916-8382.pdf#page=1","P205B",
                "2014–2015: недостоверная характеристика термодатчика бака DEF."),
            one(BulletinFamily.ISUZU_N_2022_24_IE1_CB24L001,"2024/MC-11005679-0001.pdf#page=1","P2201",
                "Некорректная характеристика первого датчика NOx; кампания V2403 касается также ошибки ECM/DCU калибровки."),
            one(BulletinFamily.ISUZU_N_2022_24_IE1_CB24L001,"2024/MC-11005679-0001.pdf#page=1","P20EE",
                "Недостаточная эффективность нейтрализации NOx; применимость кампании V2403 проверять по VIN.")
        ) +
        listOf("P1381","P1382","U2105","U1001","U0140","U0101","U0100","U0212","U0129","U0028").map{
            one(BulletinFamily.ISUZU_N_2022_FMS_SB22J001,"2022/MC-10214883-0001.pdf#page=1",it,
                "Совместный код при неправильной исходной конфигурации интерфейса FMS. SB22-J-001 не определяет индивидуальное значение кода.")
        }
}
