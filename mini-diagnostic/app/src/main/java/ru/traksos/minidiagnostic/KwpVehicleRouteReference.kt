package ru.traksos.minidiagnostic

// Vehicle-side historical documentation only. Never convert these rows into
// CDP selector nibbles or live profiles. Year of publication != fitment year.
internal object KwpVehicleRouteReference {
    data class Line(val pin:Int,val name:String,val wire:String?=null,val endpoint:String?=null,
        val afterYear:Int?=null)
    enum class BusKind { CAN, J1708 }
    data class Bus(val kind:BusKind,val pinA:String,val pinB:String,val label:String,
        val bitrateKbps:Int?=null)
    enum class SourceLevel { OEM_REFERENCE, SCANNER_REFERENCE, SECONDARY_CONFLICTING, SECONDARY_UNCONFIRMED }
    data class Edition(val id:String,val make:String,val models:List<String>,val connector:String,
        val sourceYear:Int,val scope:String,val lines:List<Line>,val excluded:String,val source:String,
        val buses:List<Bus> = emptyList(),
        val level:SourceLevel = SourceLevel.OEM_REFERENCE)
    const val MB="https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/Mercedes-Benz-Actros-MP-II-Service-Manual.pdf#page=48"
    const val MAN="https://pdfcoffee.com/man-t18-edc7-pdf-pdf-free.html"
    const val IVECO="https://s7609befdab33e790.jimcontent.com/download/version/1631823457/module/7046724213/name/Iveco%20EuroCargo%20Electrical%20Service%20Manual%202003.pdf#page=79"
    const val DAF="https://www.dafbbi.com/-/media/files/bbi/euro-3-5/bodybuilder-guidelines/en/bbg200919en.pdf#page=340"
    const val SCANMATIK="https://www.scanmatik.ru/downloads/Scanmatik2.pdf"
    const val RENAULT="https://pinoutguide.com/CarElectronics/Renault_Magnum_Midlum_Pre_pinout.shtml"
    const val VOLVO="https://pinoutguide.com/CarElectronics/Volvo_truck_8_pole_diagno_pinout.shtml"
    const val SCANIA="https://pinoutguide.com/CarElectronics/Scania_D-94_R-94_R-114_R_pinout.shtml"
    val editions=listOf(
        Edition("mb-mp2-x13","Mercedes-Benz",listOf("Actros MP2"),"X13 · 16 контактов",2002,
            "Учебное руководство MP2 от 14.11.2002, стр. 40. Не переносить на MP3 без схемы.",
            listOf(Line(7,"Общая K-Line")), "4/5 — масса; 8 — клемма 15; 16 — клемма 30; 9 — MR, тип сигнала не подтверждён.",MB),
        Edition("man-x200-12","MAN",listOf("TGA","TGL","TGM","TGX","TGS"),"X200 · 12 контактов",2004,
            "Ранний вариант X200 из MAN T18, 6-е издание. 2004 — ориентир перехода, не дата применимости всех моделей.",
            listOf(Line(4,"Общая диагностика","16202","X2544")), "9 — масса; 10/11 — питание; 12 — сигнал генератора.",MAN),
        Edition("man-x200-16","MAN",listOf("TGA","TGL","TGM","TGX","TGS"),"X200 HD-OBD · 16 контактов",2004,
            "Поздний вариант X200 из MAN T18. Проверить фактический тип; внедрение с 2004 года не было одновременным.",
            listOf(Line(3,"Общая диагностика","16202","X2544")), "4 — масса; 6/14 — CAN; 8/16 — питание; 7 не назначен в данной таблице.",MAN,listOf(Bus(BusKind.CAN,"6","14","CAN по таблице X200"))),
        Edition("iveco-30-2003","Iveco",listOf("Eurocargo Tector"),"Круглый · 30 контактов",2003,
            "Print 603.93.183, II.39, рис. 32. Не распространять автоматически на MY2008.",
            listOf(Line(2,"EDC","2298"),Line(4,"ABS","2299"),Line(10,"AIR TOP 2000","2295"),
                Line(12,"Иммобилайзер — только справка","2292"),Line(14,"K-Line, блок не указан — только справка","2296"),
                Line(16,"ECAS","2294")),
            "1/3/13 — L-Line; 11 — клемма 15; 21/22 — CAN; 29 — масса; 30 — питание. Не путать номера круглого разъёма и CDP.",IVECO,listOf(Bus(BusKind.CAN,"21","22","CAN H/L"))),
        Edition("daf-lf-cf65-a100","DAF",listOf("LF","CF65"),"A100 HD-OBD · 16 контактов",2009,
            "Bodybuilders’ Guidelines 200919, стр. 338–339, отдельная таблица LF/CF65.",
            listOf(Line(3,"EBS","3425","D329:A10/A11"),
                Line(8,"Группа ЭБУ","3646","D905:10; D940:15; D929:9; D911:B15"),
                Line(9,"Группа ЭБУ","4732","D356L:C4; D851:3/4"),
                Line(12,"DIP4","4733","D899:03"),Line(15,"ACH-EW","3037","D521:4")),
            "1/16 — питание; 4/5 — масса; 6/14 — CAN; 7 не назначен.",DAF,listOf(Bus(BusKind.CAN,"6","14","CAN H/L"))),
        Edition("daf-cf-xf-a100","DAF",listOf("CF75","CF85","XF"),"A100 HD-OBD · 16 контактов",2009,
            "Bodybuilders’ Guidelines 200919, стр. 339, отдельная таблица CF/XF.",
            listOf(Line(2,"Отопитель","3797","B473:11"),Line(3,"EBS","3425","D329:A10/A11"),
                Line(8,"CDS","3646","D905:10"),Line(10,"AS-Tronic","3065","D954:A2"),
                Line(11,"EST42","4883","D902:14"),Line(12,"DIP4","4733","D899:03"),
                Line(13,"AGS","3470","B344:03"),Line(15,"ACH-EW","3037","D979:B3")),
            "1/16 — питание; 4/5 — масса; 6/14 — CAN; 7/9 не назначены.",DAF,listOf(Bus(BusKind.CAN,"6","14","CAN H/L"))),
        Edition("kamaz-j1962-sm","КамАЗ",listOf("5490","54901","Классический"),"J1962 · 16 контактов",2026,
            "Сканматик 2.22.4, §6.6.1. Общая таблица марки, не конкретная схема 5490/54901. Контакт 1 ABS указан только после 2020 г.; наличие остальных линий зависит от ЭБУ.",
            listOf(Line(7,"Двигатель"),Line(9,"ABS — уточнить тип блока"),Line(1,"ABS после 2020 года",afterYear=2020)),
            "4/5 — масса; 16 — плюс АКБ; 15 — L-Line ABS. CAN1 и CAN2 не соединять.",
            SCANMATIK+"#page=79",listOf(Bus(BusKind.CAN,"6","14","CAN1 H/L"),
                Bus(BusKind.CAN,"12","13","CAN2 H/L · Daimler MR, CBCU3")),SourceLevel.SCANNER_REFERENCE),
        Edition("kamaz-iso16-abs","КамАЗ",listOf("Классический"),"ISO-16 · круглый ABS",2026,
            "Сканматик §6.6.1 и §5.1.3. Отдельная колодка тормозной системы, не J1962.",
            listOf(Line(8,"ABS")), "1 — плюс АКБ; 2 — масса; остальное не установлено.",
            SCANMATIK+"#page=79",level=SourceLevel.SCANNER_REFERENCE),
        Edition("kamaz-deutsch9-cummins","КамАЗ",listOf("Классический"),"Deutsch-9 · Cummins",2026,
            "Сканматик §6.6.1: для двигателей Cummins; наличие подтверждать по комплектации.",
            emptyList(),"A — масса; B — плюс АКБ; K-Line не указана.",
            SCANMATIK+"#page=79",listOf(Bus(BusKind.CAN,"C","D","CAN H/L")),SourceLevel.SCANNER_REFERENCE),
        Edition("maz-j1962-sm","МАЗ",listOf("5440","6430","5340","6312","206"),"J1962 · 16 контактов",2026,
            "Сканматик §6.7.1: WABCO ABS; §5.1.3 отдельно указывает Knorr ABS 6. Не считать оба контакта ABS взаимозаменяемыми.",
            listOf(Line(3,"WABCO ABS"),Line(7,"Двигатель"),Line(9,"Knorr ABS 6 — только соответствующий ЭБУ",endpoint="X1:13")),
            "4/5 — масса; 16 — плюс АКБ; 15 — L-Line.",
            SCANMATIK+"#page=83",listOf(Bus(BusKind.CAN,"6","14","CAN1 H/L")),SourceLevel.SCANNER_REFERENCE),
        Edition("maz-206-benz14","МАЗ",listOf("206"),"Mercedes · круглый 14 контактов",2026,
            "Сканматик §6.7.1: именно МАЗ-206; не переносить на Actros или другие МАЗ.",
            listOf(Line(5,"Двигатель"),Line(14,"ADM")), "1 — плюс АКБ; 2 — масса; CAN не указан.",
            SCANMATIK+"#page=83",level=SourceLevel.SCANNER_REFERENCE),
        Edition("maz-deutsch9","МАЗ",listOf("5440","6430","5340","6312","206"),"Deutsch-9",2026,
            "Сканматик §6.7.1, общий вариант марки; не подтверждает наличие на выбранном шасси.",
            emptyList(),"A — масса; B — плюс АКБ; K-Line не указана.",
            SCANMATIK+"#page=83",listOf(Bus(BusKind.CAN,"C","D","CAN H/L")),SourceLevel.SCANNER_REFERENCE),
        Edition("maz-iso16-knorr","МАЗ",listOf("5440","6430","5340","6312"),"ISO-16 · круглый ABS",2026,
            "Сканматик §5.1.3: вариант Knorr ABS 6. Наличие именно этой колодки необходимо подтвердить.",
            listOf(Line(8,"Knorr ABS 6",endpoint="X1:13")), "1 — плюс АКБ; 2 — масса.",
            SCANMATIK+"#page=46",level=SourceLevel.SCANNER_REFERENCE),
        Edition("renault-legacy12","Renault",listOf("Magnum","Premium","Midlum","Kerax"),"Старый 12-pin",2018,
            "Вторичный справочник без подтверждённых отзывов. Не установлен точный год/ЭБУ; требуется заводская схема.",
            listOf(Line(11,"ISO9141-2, блок не уточнён")),"2 — плюс 24 В; 5 — масса.",
            RENAULT,listOf(Bus(BusKind.J1708,"8","9","J1708 +/−")),SourceLevel.SECONDARY_UNCONFIRMED),
        Edition("volvo-8-j1708","Volvo",listOf("FH","FH12","FH16","FM","FM7","FM9","FM10","FM12","FL6"),"8-pin · вариант J1708",2018,
            "Вторичный справочник: 4/7 также указаны как CAN в другой версии FH12/FH16. Не выбирать протокол по внешнему виду.",
            emptyList(),"1 — масса; 8 — плюс 24 В; K-Line не установлена.",
            VOLVO,listOf(Bus(BusKind.J1708,"4","7","J1708 +/−")),SourceLevel.SECONDARY_CONFLICTING),
        Edition("volvo-8-can","Volvo",listOf("FH12","FH16"),"8-pin · вариант CAN",2018,
            "Вторичный справочник: 4/7 CAN, полярность не приведена. Конфликтует с J1708; требуется заводская схема по шасси.",
            emptyList(),"1 — масса; 8 — плюс 24 В; K-Line не установлена.",
            VOLVO,listOf(Bus(BusKind.CAN,"4","7","CAN · полярность не подтверждена")),SourceLevel.SECONDARY_CONFLICTING),
        Edition("scania-4-16-secondary","Scania",listOf("D-94","R-94","R-114","R-124","R-164"),"16-pin · исследовательский вариант",2018,
            "Вторичный справочник перечисляет только эти модели, без годов, отзывов и подтверждённой схемы. Напряжение питания требует отдельной сверки. Не применять к P/R/T или всем 4-series.",
            listOf(Line(8,"K-Line, блок не уточнён")),"Назначение остальных контактов и напряжение не подтверждены для конкретной машины.",
            SCANIA,level=SourceLevel.SECONDARY_UNCONFIRMED)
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
    fun linesForYear(edition:Edition,year:Int):List<Line> =
        if(year !in 1990..2026) emptyList() else edition.lines.filter{it.afterYear==null || year>it.afterYear}
    fun liveProfilesForReference(editionId:String):List<KwpApprovedTarget> {
        // No validated conversion from this historical catalogue to VCI routing.
        return emptyList()
    }
}
