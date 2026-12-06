package ru.traksos.minidiagnostic

// The FST is available as a text transcription; drawings not verified.
internal object VolvoD6bReference {
    private const val FST="https://www.scribd.com/document/563408672/23-104-Fault-Tracing-on-D6B-Engines-11-03-2011"
    private const val SECONDARY="https://truckmanualshub.com/mid128-fault-code-volvo-engine-control-units/"
    val entries=listOf(
        TruckBulletinCode(BulletinFamily.VOLVO_FL6_D6B_FST23104,"MID 128 PID 78 FMI 4","D6B: при пуске проверить датчик давления топлива, возможен отказ.",FST),
        TruckBulletinCode(BulletinFamily.VOLVO_D6B_FUEL_SECONDARY,"MID 128 SID 231 FMI 13","D6B: ТНВД не получает сообщения EECU, перегрузка канала по вторичной таблице.",SECONDARY),
        TruckBulletinCode(BulletinFamily.VOLVO_D6B_D7C_D10B_D12C_FUEL_SECONDARY,"MID 128 PID 94 FMI 1","Недостаточное давление подачи топлива для D6B/D7C/D10B/D12C.",SECONDARY)
    )
    fun lookup(row:TruckBulletinCode):MiniRepairReference? {
        if(row !in entries)return null
        val check=when(row.family){
            BulletinFamily.VOLVO_FL6_D6B_FST23104->listOf("Подтвердить D6B 180–250 л.с. и VP44; сохранить DTC и условия прокрутки.",
                "Проверить подачу, утечки, фильтр, подкачивающий насос и цепь реле. Сопоставить давление с показанием VCADS-PRO. FST указывает датчик давления как вероятную причину кода, появляющегося при прокрутке.",
                "При остановках проверить массы тахографа, соединения за АКБ и бардачком, контакты AC/EA/EB/EM. При недостаточном давлении выполнить штатную проверку клапана и VP44 в сервисе.",
                "Не ослаблять топливные соединения при работающем двигателе. Измерять внутреннее давление только штатным оборудованием на предназначенной контрольной точке согласно SB 230-80.")
            BulletinFamily.VOLVO_D6B_FUEL_SECONDARY->listOf("Подтвердить D6B; проверить питание и массу блока насоса и EECU, разъёмы, жгут, канал J1939 и сопутствующие DTC по схеме.",
                "Не менять ТНВД или ЭБУ по одному сетевому коду; сверить точную ревизию и заводскую процедуру.")
            else->listOf("Подтвердить один из четырёх двигателей в области применимости. Проверить фильтр, подсос воздуха, утечки, насос подачи, перепускной клапан и датчик. Сопоставить давление с манометром по процедуре изготовителя.",
                "Не использовать нормы D6B VP44 для D7C/D10B/D12C; D16B не включён.")
        }
        val measurements=if(row.family==BulletinFamily.VOLVO_FL6_D6B_FST23104)listOf(
            "FST 23-104, стр. 1: подкачивающий насос питается от 24 В через реле 3091, управление массой EECU, вывод 10; первые 5 секунд после включения зажигания. Сверить разъём по схеме, не перемыкать выводы.",
            "Давление подачи по VCADS-PRO при прокрутке −20…+30 кПа; при работающем двигателе −20…+80 кПа (ссылка на SB 230-80 стр. 5).",
            "Перепускной клапан Bosch 1 467 445 007: открытие 100 кПа (SB 230-80 стр. 6).",
            "Внутреннее давление VP44: при прокрутке выше 2 бар, холостой ход выше 5 бар, повышенный холостой ход выше 17 бар. Манометр 0–25 бар; только штатная контрольная точка и условия FST.",
            "Текстовая копия; исходные схемы и рисунок контрольной точки не проверены. Подтвердить оригинал и конфигурацию перед измерением."
        )else listOf("Оригинальные нормы, пины и сопротивления для этой ревизии не подтверждены; необходима заводская схема.")
        return MiniRepairReference(row.family.title+". "+row.family.scope,row.description,check,measurements,null,
            listOf(MiniRepairMaterial(if(row.family==BulletinFamily.VOLVO_FL6_D6B_FST23104)"FST 23-104, стр. 1–2 (текстовая копия)" else "Вторичная таблица MID 128",row.source)),false)
    }
}
