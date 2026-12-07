package ru.traksos.minidiagnostic

// Vehicle-side historical documentation only. Never convert these rows into
// CDP selector nibbles or live profiles. Year of publication != fitment year.
internal object KwpVehicleRouteReference {
    data class Line(val pin:Int,val name:String,val wire:String?=null,val endpoint:String?=null)
    data class Edition(val id:String,val make:String,val models:List<String>,val connector:String,
        val sourceYear:Int,val scope:String,val lines:List<Line>,val excluded:String,val source:String)
    const val MB="https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/Mercedes-Benz-Actros-MP-II-Service-Manual.pdf#page=48"
    const val MAN="https://pdfcoffee.com/man-t18-edc7-pdf-pdf-free.html"
    const val IVECO="https://s7609befdab33e790.jimcontent.com/download/version/1631823457/module/7046724213/name/Iveco%20EuroCargo%20Electrical%20Service%20Manual%202003.pdf#page=79"
    const val DAF="https://www.dafbbi.com/-/media/files/bbi/euro-3-5/bodybuilder-guidelines/en/bbg200919en.pdf#page=340"
    val editions=listOf(
        Edition("mb-mp2-x13","Mercedes-Benz",listOf("Actros MP2"),"X13 · 16 контактов",2002,
            "Учебное руководство MP2 от 14.11.2002, стр. 40. Не переносить на MP3 без схемы.",
            listOf(Line(7,"Общая K-Line")), "4/5 — масса; 8 — клемма 15; 16 — клемма 30; 9 — MR, тип сигнала не подтверждён.",MB),
        Edition("man-x200-12","MAN",listOf("TGA","TGL","TGM","TGX","TGS"),"X200 · 12 контактов",2004,
            "Ранний вариант X200 из MAN T18, 6-е издание. 2004 — ориентир перехода, не дата применимости всех моделей.",
            listOf(Line(4,"Общая диагностика","16202","X2544")), "9 — масса; 10/11 — питание; 12 — сигнал генератора.",MAN),
        Edition("man-x200-16","MAN",listOf("TGA","TGL","TGM","TGX","TGS"),"X200 HD-OBD · 16 контактов",2004,
            "Поздний вариант X200 из MAN T18. Проверить фактический тип; внедрение с 2004 года не было одновременным.",
            listOf(Line(3,"Общая диагностика","16202","X2544")), "4 — масса; 6/14 — CAN; 8/16 — питание; 7 не назначен в данной таблице.",MAN),
        Edition("iveco-30-2003","Iveco",listOf("Eurocargo Tector"),"Круглый · 30 контактов",2003,
            "Print 603.93.183, II.39, рис. 32. Не распространять автоматически на MY2008.",
            listOf(Line(2,"EDC","2298"),Line(4,"ABS","2299"),Line(10,"AIR TOP 2000","2295"),
                Line(12,"Иммобилайзер — только справка","2292"),Line(14,"K-Line, блок не указан — только справка","2296"),
                Line(16,"ECAS","2294")),
            "1/3/13 — L-Line; 11 — клемма 15; 21/22 — CAN; 29 — масса; 30 — питание. Не путать номера круглого разъёма и CDP.",IVECO),
        Edition("daf-lf-cf65-a100","DAF",listOf("LF","CF65"),"A100 HD-OBD · 16 контактов",2009,
            "Bodybuilders’ Guidelines 200919, стр. 338–339, отдельная таблица LF/CF65.",
            listOf(Line(3,"EBS","3425","D329:A10/A11"),
                Line(8,"Группа ЭБУ","3646","D905:10; D940:15; D929:9; D911:B15"),
                Line(9,"Группа ЭБУ","4732","D356L:C4; D851:3/4"),
                Line(12,"DIP4","4733","D899:03"),Line(15,"ACH-EW","3037","D521:4")),
            "1/16 — питание; 4/5 — масса; 6/14 — CAN; 7 не назначен.",DAF),
        Edition("daf-cf-xf-a100","DAF",listOf("CF75","CF85","XF"),"A100 HD-OBD · 16 контактов",2009,
            "Bodybuilders’ Guidelines 200919, стр. 339, отдельная таблица CF/XF.",
            listOf(Line(2,"Отопитель","3797","B473:11"),Line(3,"EBS","3425","D329:A10/A11"),
                Line(8,"CDS","3646","D905:10"),Line(10,"AS-Tronic","3065","D954:A2"),
                Line(11,"EST42","4883","D902:14"),Line(12,"DIP4","4733","D899:03"),
                Line(13,"AGS","3470","B344:03"),Line(15,"ACH-EW","3037","D979:B3")),
            "1/16 — питание; 4/5 — масса; 6/14 — CAN; 7/9 не назначены.",DAF)
    )
    val makes = (editions.map{it.make}+listOf("Scania","Volvo","Renault","КамАЗ","МАЗ","Другие")).distinct()
    private val knownModels = mapOf(
        "Mercedes-Benz" to listOf("Actros MP1","Actros MP2","Actros MP3","Actros MP4","Actros MP5","Axor","Atego"),
        "Iveco" to listOf("Eurocargo Tector","Eurocargo MY2008","Stralis","Trakker","S-Way"),
        "DAF" to listOf("LF","CF65","CF75","CF85","XF","XF95","XF105","XF106"),
        "Scania" to listOf("4 series","P","G","R","S"),
        "Volvo" to listOf("FH","FM","FL","FE"),
        "Renault" to listOf("Magnum","Premium","Midlum","T","C","K"),
        "КамАЗ" to listOf("5490","54901","Классический"),
        "МАЗ" to listOf("5440","6430","5340","6312")
    )
    fun models(make:String):List<String> =
        (knownModels[make].orEmpty()+editions.filter{it.make==make}.flatMap{it.models}).distinct()
    // Year is mandatory for the operator workflow, but cannot prove fitment.
    // Unknown or unsupported model returns no candidates; no fallback to another make.
    fun candidates(make:String,model:String,year:Int?):List<Edition> =
        if(year==null || year !in 1990..2026) emptyList()
        else editions.filter{it.make==make && model in it.models}
    fun liveProfilesForReference(editionId:String):List<KwpApprovedTarget> {
        // No validated conversion from this historical catalogue to VCI routing.
        return emptyList()
    }
}
