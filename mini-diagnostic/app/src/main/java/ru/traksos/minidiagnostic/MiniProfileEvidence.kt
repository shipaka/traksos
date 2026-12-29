package ru.traksos.minidiagnostic

// Reference only. Source models describe the manuals, not guaranteed fitment.
// https://cargeek.live/docs/Volvo_FH_FM_Wiring_Diagram.pdf#page=121
// https://www.5021.tips/ujanja/wp-content/uploads/2024/07/technical-note-diagnostics-i-subject-programming-an-electronic-control-unit.pdf#page=7
internal object MiniProfileEvidence {
    private val roles=mapOf(
        ("Volvo" to 128) to "EMS · управление двигателем",
        ("Volvo" to 130) to "TECU · коробка передач",
        ("Volvo" to 136) to "Тормоза · ABS или EBS",
        ("Volvo" to 140) to "Приборная панель",
        ("Volvo" to 141) to "TGW · шлюз телематики",
        ("Volvo" to 142) to "Volvo Link",
        ("Volvo" to 144) to "VECU · управление автомобилем",
        ("Volvo" to 146) to "Климатическая установка",
        ("Volvo" to 150) to "ECS · пневмоподвеска",
        ("Volvo" to 163) to "Иммобилайзер",
        ("Volvo" to 166) to "TPM · давление в шинах",
        ("Volvo" to 179) to "Шлюз FMS",
        ("Volvo" to 184) to "RAS · управление задней осью",
        ("Volvo" to 203) to "FMS или терминал TTU",
        ("Volvo" to 214) to "Охранная сигнализация",
        ("Volvo" to 216) to "LCM · управление освещением",
        ("Volvo" to 219) to "Радар адаптивного круиз-контроля",
        ("Volvo" to 220) to "Тахограф",
        ("Volvo" to 222) to "Ретардер",
        ("Volvo" to 223) to "GSECU · выбор передач",
        ("Volvo" to 231) to "Телефон",
        ("Volvo" to 232) to "SRS · пассивная безопасность",
        ("Volvo" to 249) to "BBM · модуль надстройки",
        ("Renault Trucks" to 128) to "Управление двигателем",
        ("Renault Trucks" to 130) to "Роботизированная коробка передач",
        ("Renault Trucks" to 136) to "Тормоза и курсовая устойчивость",
        ("Renault Trucks" to 140) to "Дисплей",
        ("Renault Trucks" to 141) to "Шлюз телематики",
        ("Renault Trucks" to 144) to "Управление автомобилем",
        ("Renault Trucks" to 150) to "Подвеска",
        ("Renault Trucks" to 163) to "Иммобилайзер",
        ("Renault Trucks" to 166) to "Контроль давления в шинах",
        ("Renault Trucks" to 179) to "Шлюз FMS",
        ("Renault Trucks" to 184) to "Подруливание задней оси",
        ("Renault Trucks" to 185) to "Управление давлением воздуха",
        ("Renault Trucks" to 203) to "Транспортная информация",
        ("Renault Trucks" to 214) to "Сигнализация",
        ("Renault Trucks" to 216) to "Управление указателями поворота",
        ("Renault Trucks" to 220) to "Тахограф",
        ("Renault Trucks" to 223) to "Интерфейс рычага КПП",
        ("Renault Trucks" to 233) to "Дозирование AdBlue",
        ("Renault Trucks" to 249) to "Модуль надстройки",
    )
    // Additional candidates require both a full short key and a matching subsystem.
    private val byName=mapOf(
        130 to setOf("ishift","geartronic","optidriver2"),
        136 to setOf("abs","ebs","ebsbasic","ebsfull"),
        140 to setOf("inst","instrument"),
        150 to setOf("ecs2","ecs3","air","fl","fe")
    )
    fun mid(v:MiniProfileIndex.Variant):Int? {
        if(v.excluded || v.pattern!="*" || v.key.length!=2)return null
        val n=v.key.toIntOrNull(16) ?:return null
        if((v.make to n) !in roles)return null
        if(v.state=="mid")return n
        val family=v.name.split('_').getOrNull(1) ?:return null
        if(family in setOf("fl","fe") && !v.name.contains("_air"))return null
        return n.takeIf{family in byName[n].orEmpty()}
    }

    // ISO 15765-2 normal fixed, conditional on the observed key being a response.
    // https://eclipse-openbsw.github.io/openbsw/sphinx_docs/libs/bsw/docan/doc/user/normalfixedaddressing.html
    private val full=Regex("18DA[0-9A-F]{4}")
    fun request(v:MiniProfileIndex.Variant):String? {
        if(v.excluded || !full.matches(v.key))return null
        val tester=when(v.make){
            "Volvo","Renault Trucks" -> "F2"
            "Scania" -> "FA"
            "Mercedes-Benz" -> "F1"
            "Allison" -> "F9"
            else -> return null
        }
        if(v.key.substring(4,6)!=tester)return null
        return "18DA"+v.key.takeLast(2)+tester
    }

    // scania.pcap 75549 and 123.pcapng 4895. Setup ACK, no identity.
    private const val alternate="*66A_1_500_1CDA00FA_1CDAFA00_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400"
    fun secondary(v:MiniProfileIndex.Variant)=v.make=="Scania" && v.sim=="2" &&
        v.name=="8hdscaems_emd1_1" && v.key=="1CDAFA00" && v.pattern=="6A_1_500_1CDA00FA_*"
    fun note(v:MiniProfileIndex.Variant):String {
        if(v.excluded)return ""
        val n=mid(v)
        if(n!=null){
            val book=if(v.make=="Volvo")"FH / FM · 2007" else "Magnum, Premium, Kerax, Midlum DXi · 2014"
            val basis=if(v.state=="mid")"MID из имени" else "Предполагаемый MID по ключу и системе"
            val cable=if(v.make=="Volvo" && n==128)
                "\nОтдельная запись FM12 2003 · J1708 · *66F_80. Дважды Wrong cable до ответа ЭБУ. Применимость к этому профилю не установлена." else ""
            return "$basis · MID $n · "+roles.getValue(v.make to n)+"\nСправочник $book. Линию и разъём сверить по шасси."+cable
        }
        if(secondary(v))return "Scania S 2018 · CAN 6/14 · 500 кбит/с. USB и Bluetooth · "+alternate+
            "\nПодтверждена настройка адаптера, идентификация не получена. SIM 2 по совпадению пары ID."
        if(v.state=="k3")return "K-Line · контакт 3 · цель "+v.key+" · тестер F0. Только шаблон, без проверки на машине."
        val tx=request(v) ?:return ""
        val speed=v.pattern.split('_').getOrNull(2)?.toIntOrNull()
        val rate=if(speed==null)"" else " · $speed кбит/с"
        val source=if(v.opening.split('_').getOrNull(3)==tx)"Пара из записи" else "Расчётная пара при адресации ISO 15765-2 Normal Fixed"
        return "$source$rate\nЗапрос $tx → ответ "+v.key+" · тестер "+tx.takeLast(2)
    }
}
