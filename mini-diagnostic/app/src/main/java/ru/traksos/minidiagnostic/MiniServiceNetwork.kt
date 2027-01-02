package ru.traksos.minidiagnostic

/** User-verified service lead for an existing generic J1939 reader.
 * Years constrain the picker only. No mapping from a model to vehicle-side pins.
 * Never override an existing exact offer, and never treat FMS as a service port.
 * KAMAZ 740 E3 / MS6.1: https://sillan.kz/upload/iblock/27b/ay6cbfhcnwt0e4t12v906vazfzkg30h8.pdf#page=11
 * Foton: https://oss-public.fcar.com/public/car-file/a7/cf/cardb/diesel/bqfoton/v8.21/enfunc.pdf#page=23
 * Scania lead: https://docs.autopi.io/hardware/accessories/scania-16pin-j1939-obd2/
 */
internal object MiniServiceNetwork {
    const val scope="SERVICE_LEAD"
    private data class Group(val make:String,val models:Set<String>,val years:IntRange,val note:String)
    private fun group(make:String,models:String,years:IntRange,note:String)=
        Group(make,models.split('|').toSet(),years,note)
    // Jaltest Application List 12.2 pp.67–69, https://testere-auto.ro/documente/jaltest-link.pdf#page=68
    // Only 5308 and 65228 explicitly identify J1939. Other entries establish EDC only.
    private const val verify=" По схеме шасси подтвердите сервисную J1939 именно этого ЭБУ. При неизвестном протоколе, K-line или выходе телематики отмените опрос."
    private val groups=listOf(
        // Engine applications only. No inference of diagnostic pins from a Cummins badge.
        // https://dongfeng.com.ec/listings/dfl-3251a1/ and https://www.dongfeng.ru/
        group("Dongfeng","DFL",2008..2026,"Только DFL 3251A1, Cummins ISLe 375 30."+verify),
        group("Dongfeng","GX",2020..2026,"Только GX 4×2, Cummins ISZ520."+verify),
        group("Dongfeng","KL",2019..2026,"Только Tianlong KL с Dongfeng Cummins ISZ 13 л."+verify),
        group("Dongfeng","KC",2015..2026,"Только самосвал KC 6×4 или 8×4 с Cummins ISLe340 50 или ISL380 50."+verify),
        // https://www.jac-russia.ru/ Euro V equipment
        group("JAC","N75|N90",2015..2026,"Только Cummins ISF3.8S5154 Евро-5."+verify),
        group("JAC","N120",2015..2026,"Только Cummins ISF3.8S5168 Евро-5."+verify),
        // https://www.fotonmotor.com/product/aumark/aumark-s.html
        group("Foton","Aumark S",2017..2026,"Только Cummins ISF 2.8 или 3.8. Не использовать схему Auman."+verify),
        // Jaltest Hino Ranger/500 (3675), Profia/700 (3676) list CAN and K-line separately.
        group("Hino","500",2009..2026,"Только Ranger 500, ECM J08E CAN. Наличие CAN на 6/14 для мониторинга не подтверждает диагностику."+verify),
        group("Hino","700",2009..2026,"Только Profia 700, ECM E13C CAN."+verify),
        group("КамАЗ","5308",2007..2026,
            "Только Cummins ISBe4 с сервисной J1939. Для ISBe4 также встречается J1708, его этим кабелем не проверяем."),
        group("КамАЗ","65228",2007..2026,
            "Только EDC Cummins с сервисной J1939. Подтвердите исполнение двигателя и кабеля."),
        group("КамАЗ","4308|43253|44108|53228|53229|54115|6460|65225|65226",2007..2026,
            "Кандидат по EDC Cummins. Протокол модели не установлен. Продолжайте только если схема именно этого ЭБУ подтверждает сервисную J1939. Для J1708 или K-line отмените чтение."),
        group("КамАЗ","43114|43118|4326|53215|5350|53605|5460|55111|65111|65115|65116|65117|6520|6522|6540",2007..2013,
            "Только двигатель 740 Евро-3, Bosch MS 6.1 с J1939. Вариант KWP не подходит."),
        group("MAN","TGX|TGS|TGL|TGM",2012..2026,
            "Только X200 на 16 контактов с подтверждённым J1939. Для 12-контактной колодки или K-line отмените опрос."),
        group("Volvo","FH|FH4|FH12|FH13|FH16|FM|FM4|FM9|FM11|FM12|FM13|FMX|FL|FE",2006..2026,
            "Только сервисный канал J1939 двигателя. Исключить J1708, ISO 15765 и выход FMS. Для 8-контактной розетки нужна схема переходника."),
        group("Scania","P|G|R|S|L",2017..2026,
            "Подтвердите доступ диагностического прибора к J1939 через специальный кабель Scania. Исключить C137, FMS и сеть кузовного оборудования."),
        group("Mercedes-Benz","Actros|Actros 3|Actros 4|Actros 5|Actros L|Actros F|Arocs|Antos|Axor|Atego",2009..2026,
            "Только отдельный подтверждённый сервисный доступ к J1939. Шлюз CAN 10, K-line MP3, обычный OBD и FMS не подтверждают его наличие."),
        group("IVECO","Stralis|Trakker|Eurocargo|S-Way|X-Way|T-Way",2006..2026,
            "Сверьте исполнение EDC и диагностический кабель IVECO. Не использовать вывод FMS, разъём кузовщика или внутреннюю VDB."),
        group("Foton","Auman|Auman EST|Auman D|Auman GTL|Auman ETX|Auman TX|Auman TL",2008..2026,
            "Только Auman с Cummins ISDe или ISC/ISL при подтверждении диагностики J1939 для данного двигателя."),
        group("FAW","J6|J6P|J6M|J7|JH6|CA4180|CA4250|CA3250",2010..2026,
            "Подтвердите сервисный канал J1939. Схему CAN2 от LNG нельзя переносить на дизель."),
        group("SITRAK","C7H|C9H",2014..2026,
            "Только диагностический доступ к J1939. Внутренние сети E-CAN и P-CAN не определяют контакты разъёма."),
        group("HOWO","TX|TH7|T7H|MAX|TX7|MATE|NX",2012..2026,
            "Сверьте двигатель, версию Sinotruk и назначение сервисного разъёма. Телематику исключить."),
        group("Shacman","H3000|M3000|L3000|F2000|H3000S|M3000S|L5000",2008..2026,
            "Сверьте двигатель и сервисный кабель. Не переносить распиновку X6000.")
    )
    fun has(make:String,model:String)=groups.any{it.make==make && model in it.models}
    // Connector references only. Never derive a transmission route from these notes.
    private fun wiring(v:MiniSelectedRead):String=when{
        // https://online.flipbuilder.com/smqd/cyky/files/basic-html/page458.html
        v.make=="Foton" && v.model=="Auman EST" ->
            "Только для исполнения EST-M по DI-404 на 16-контактной колодке CAN 6H/14L, K-line 7, приборы 9. Сверьте исполнение, не переносите на другие EST."
        // https://ru.scribd.com/document/1049742376/4-FAW table 1.1
        v.make=="FAW" && v.model=="J6" ->
            "Для Bosch IV/V диагностическая CAN идёт с 6H/14L на K75/K53 ЭБУ. Пара 3H/11L на K54/K76 служит для обмена. Проверьте протокол диагностики отдельно."
        // https://manualmachine.com/sinotruk/c7h/28646993-service-manual/ §1.2.1
        v.make=="SITRAK" && v.model=="C7H" ->
            "В схеме с четырьмя сетями D-CAN работает по UDS на 500 кбит/с. На ней этот опрос запрещён. P-CAN и E-CAN используют J1939 на 250 кбит/с внутри машины."
        // https://es.scribd.com/document/1093790443/81992987653-Sistema-electrico-Power-Train-Manager-PTM-TGX-Y-TGS-pdf
        v.make=="MAN" && v.model in setOf("TGX","TGS") ->
            "На X200 в схеме PTM контакты 2 и 9–13 не задействованы, 6H/14L относятся к HD-OBD CAN. Это не подтверждает сервисную J1939."
        v.make=="Scania" ->
            "Для круглой колодки по схеме кабеля AutoPi Scania 16 pin (не K1 и не OBD) пара 5H/9L переходит на 6H/14L. Не подключайте напрямую по этой схеме."
        // Scanmatik 2 §6.6.1 https://omas.ru/wp-content/uploads/2025/08/Scanmatik2-2_21_9.pdf#page=76
        v.make=="КамАЗ" && v.model in setOf("5308","65228","4308","43253","44108","53228","53229","54115","6460","65225","65226") ->
            "При наличии Deutsch-9 Cummins пара C High и D Low. Для подтверждённого Type I только 250 кбит/с. Круглый ISO-16 относится к ABS."
        else -> ""
    }
    // Conservative picker limits for an additional service lead only.
    // These are not end-of-production dates or authorization by year.
    // Daimler Truck, Actros F/L (2021), Arocs (2013). IVECO S-Way launch
    // 2019 and T-Way 2021, see the named European entries in MiniServiceEvidence.
    // Volvo Trucks, 10th anniversary of FMX (2020). Restrict China VI
    // family names to the same window as the corresponding chassis cards.
    fun generation(make:String,model:String):IntRange?=when(make){
        "Mercedes-Benz" -> when(model){
            "Actros 3" -> 2009..2013
            "Actros 4" -> 2012..2019
            "Actros 5" -> 2019..2026
            "Actros L","Actros F" -> 2021..2026
            "Arocs" -> 2013..2026
            "Antos" -> 2012..2018
            else -> null
        }
        "IVECO" -> when(model){
            "S-Way","X-Way" -> 2019..2026
            "T-Way" -> 2021..2026
            else -> null
        }
        "Volvo" -> when(model){
            "FH4" -> 2013..2026
            "FM4" -> 2013..2026
            "FMX" -> 2010..2026
            "FH12","FM12","FM9" -> 2006..2013
            else -> null
        }
        "FAW" -> when(model){
            "J7" -> 2018..2026
            "JH6" -> 2015..2026
            else -> null
        }
        "Foton" -> if(model in setOf("Auman EST","Auman TX"))2017..2026 else null
        "SITRAK" -> if(model=="C9H")2021..2026 else null
        "HOWO" -> if(model in setOf("MAX","TX","TX7","TH7","MATE","NX"))2021..2026 else null
        "Shacman" -> if(model in setOf("H3000S","M3000S","L5000"))2021..2026 else null
        else -> null
    }

    fun offer(v:MiniSelectedRead):MiniSelectedSae.Offer? {
        if(v.system!=null || generation(v.make,v.model)?.contains(v.year)==false)return null
        val g=groups.singleOrNull{v.make==it.make && v.model in it.models && v.year in it.years} ?:return null
        return MiniSelectedSae.Offer(listOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500),
            "Ручной режим по схеме шасси. "+g.note+" "+wiring(v)+" Контакты 6H/14L указаны только со стороны CDP+. "+
            "Нужен проверенный кабель с одной диагностической сетью на этой паре. Если назначение, питание, скорость или полярность неизвестны, отмените чтение.",scope)
    }
}
