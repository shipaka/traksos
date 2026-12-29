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
    private val groups=listOf(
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
    fun offer(v:MiniSelectedRead):MiniSelectedSae.Offer? {
        if(v.system!=null)return null
        val g=groups.singleOrNull{v.make==it.make && v.model in it.models && v.year in it.years} ?:return null
        return MiniSelectedSae.Offer(listOf(CdpJ1939Route.CAN_6_14_250,CdpJ1939Route.CAN_6_14_500),
            "Ручной режим по схеме шасси. "+g.note+" Контакты 6H/14L указаны только со стороны CDP+. "+
            "Нужен проверенный кабель с одной диагностической сетью на этой паре. Если назначение, питание, скорость или полярность неизвестны, отмените чтение.",scope)
    }
    fun guided(v:MiniSelectedRead)=MiniSelectedSae.offer(v) ?:offer(v)
    fun needsLead(scopeName:String)=scopeName==scope || scopeName=="SCANIA_PGR"
}
