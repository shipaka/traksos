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
    const val TRAKKER="https://s7609befdab33e790.jimcontent.com/download/version/1631823452/module/7046723913/name/Iveco%20EURO%20TRAKKER%20-%20REPAIR%20MANUAL%20-%20ELECTRICAL.pdf"
    const val FOTON="https://online.flipbuilder.com/smqd/cyky/files/basic-html/page458.html"
    const val MB_TRAINING="https://es.scribd.com/document/1076089590/T0244f-Instructor"
    const val STRALIS="https://www.passeidireto.com/arquivo/104439206/iveco-stralis-bc-2-circuit-diagrams-1"
    const val NEW682="https://www.scribd.com/document/1040229331/Shop-Manual-IVECO-682"
    const val EUROCARGO2008="https://www.forum-macchine.it/filedata/fetch?id=1086201"
    const val SCANIA_SOCKET="https://ru.scribd.com/document/794240019"
    const val VOLVO_NA="https://www.scribd.com/document/373418167/Volvo-J1939-J1708-Datalink-Fault-Tracing"
    const val MB_GM_2008="https://www.scribd.com/document/958271959/Mercedes-Benz-Actros-2646-electric-manual"
    const val MB_963="https://de.scribd.com/document/747034461/Truckmanualshub-com-Mercedes-Benz-Actros-Electronic-Systems-Model-963"
    const val X6000="https://shacmanafrica.co.za/wp-content/uploads/2025/02/1.X6000-Basic-Electrical-Harness-positions.pdf#page=5"
    const val RENAULT_E4_200603="https://www.scribd.com/document/895880299/03-TEA-VECU"
    const val RENAULT_E4_MAGNUM="https://www.scribd.com/document/735915479/Multiplexing-Architexture-and-the-Vecu-Euro-4"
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
        Edition("scania-4-16-secondary","Scania",listOf("D-94","R-94","R-114","R-124","R-164"),"Круглый 16-pin · исследовательский вариант",2018,
            "Два вторичных справочника согласуются по контакту 8; второй описывает круглый разъём обычно до 2004 г., но с исключениями. Это не заводская привязка модели или года. Не переносить на трапециевидный разъём.",
            listOf(Line(8,"K-Line двигателя")),"Вторая таблица: 1 — постоянный плюс; 2 — масса; 10 — L-Line двигателя. Напряжение и назначение прочих контактов сверять по шасси.",
            SCANIA,level=SourceLevel.SECONDARY_UNCONFIRMED),
        Edition("iveco-trakker-72021","Iveco",listOf("Trakker"),"72021 · круглый 30-pin",2006,
            "Trakker Euro 4/5, Print 603.93.641, стр. 77, рис. 106. Не переносить на Eurocargo Tector: назначения 12/14/16 отличаются.",
            listOf(Line(2,"EDC","2298"),Line(4,"ABS/EBS и ECAS","2299"),
                Line(6,"Intarder / EM","2293"),Line(8,"Кузовной контроллер / двери","2295"),
                Line(10,"Отопитель / климат","2296"),Line(12,"VCM","2292"),
                Line(14,"Панель приборов / тахограф","2994"),Line(16,"SCR","2257"),
                Line(18,"Eurotronic / Allison","2297")),
            "11 — клемма 15; 20 — программирование ретардера; 25 — пуск; 26/29 — сигнальная масса; 28 — скорость; 30 — плюс. Не использовать неуказанные контакты.",
            TRAKKER+"#page=77",listOf(Bus(BusKind.CAN,"21","22","VDB · H белый (Ws/Bi), L зелёный (Gn/Ve)"))),
        Edition("iveco-trakker-obd-blue","Iveco",listOf("Trakker"),"Синий OBD · 16-pin",2006,
            "Trakker Euro 4/5, Print 603.93.641, стр. 78, рис. 107. Отдельная колодка CAN ECB, не VDB.",
            emptyList(),"4 — масса; 5 — сигнальная масса; 16 — плюс АКБ; 7 и прочие не назначены в таблице.",
            TRAKKER+"#page=78",listOf(Bus(BusKind.CAN,"6","14","ECB · белый/зелёный"))),
        Edition("foton-est-m-b018","Foton",listOf("Auman EST-M"),"B018 · 16-pin",2026,
            "Руководство Auman EST-M, DI-404. Год издания не установлен; 2026 — дата исследования. EL-227 противоречит DI-404 по полярности контакта 6. Сверить схему и жгут конкретной машины.",
            listOf(Line(7,"Общая K-Line"),Line(9,"Приборная панель")),
            "4 — масса питания; 5 — сигнальная масса; 16 — плюс АКБ. F21 (10 A) в блоке панели по DI-120, питание через F/L5 по EL-227. При отключённом приборе проверить питание и массу по процедуре изготовителя. DI-404 приводит 2,5–3,5 В на 6 и 1,5–2,5 В на 14 относительно массы; из-за противоречия EL-227 эти значения не разрешают коммутацию.",
            FOTON,listOf(Bus(BusKind.CAN,"6","14","DI-404: H/L; EL-227: контакт 6 назван L, противоречие")),SourceLevel.SECONDARY_CONFLICTING),
        Edition("mb-atego-axor2-eobd","Mercedes-Benz",listOf("Atego 2","Axor 2"),"X13 · 16-pin EOBD",2011,
            "Учебный документ T0244f, NEBN-ME263, раздел X13. Указаны Atego2/Axor2 и Actros2; точный год машины не установлен. Испанский текст дважды обозначает CAN High; полярность сверить по оригиналу.",
            listOf(Line(7,"Диагностическая K-Line")),
            "4/5 — масса; 8 — клемма 15; 16 — клемма 30; 9 — MR; 10/15 — опциональные AGS2/Allison только Atego2; 12/13 — производственные сигналы.",
            MB_TRAINING,listOf(Bus(BusKind.CAN,"6","14","EOBD к Z3 · полярность текста неоднозначна")),SourceLevel.SECONDARY_CONFLICTING),
        Edition("iveco-stralis-bc2-72021","Iveco",listOf("Stralis BC2"),"72021 · круглый 30-pin",2007,
            "Print 603.93.746, март 2007, стр. 11. Только Stralis с BC2; скорость VDB 250 кбит/с по стр. 5. Не переносить на все Stralis.",
            listOf(Line(2,"EDC","2298"),Line(4,"ABS/EBS и ECAS","2299"),
                Line(6,"Intarder / EM","2293"),Line(8,"Мультиплексные блоки","2295"),
                Line(10,"Отопитель / климат","2296"),Line(12,"VCM","2292"),
                Line(14,"Панель приборов / тахограф","2994"),Line(16,"SCR","2257"),Line(18,"Eurotronic","2297")),
            "11 — клемма 15 (8802); 20 — программирование ретардера; 25 — пуск; 26/29 — сигнальная масса; 28 — скорость; 30 — плюс (7772). При отсутствии питания проверить предохранитель 2, 10 А в чёрной колодке 70601, по стр. 21. Не подавать внешнее напряжение.",
            STRALIS,listOf(Bus(BusKind.CAN,"21","22","VDB H/L",250))),
        Edition("iveco-stralis-bc2-blue","Iveco",listOf("Stralis BC2"),"Синий OBD · 16-pin",2007,
            "Print 603.93.746, март 2007, стр. 12. Здесь отдельная CAN ECB, не VDB; K-Line не назначена.",
            emptyList(),"4 — масса 0000; 5 — сигнальная масса 0050; 16 — плюс АКБ 7721. Контакт 7 свободен по таблице.",
            STRALIS,listOf(Bus(BusKind.CAN,"6","14","ECB H/L · белый/зелёный"))),
        Edition("iveco-682-round-72021","Iveco",listOf("New 682"),"72021 · круглый 30-pin",2012,
            "Print 603.95.397, июль 2012, стр. 86, рис. 77. На некоторых колодках расположение надписей 27–30 отличается; сверить номера на корпусе.",
            listOf(Line(2,"EDC","2298"),Line(4,"ABS","2299"),Line(14,"Тахограф / приборная панель","2994/2997")),
            "11 — клемма 15 (8802); 25 — сигнал пуска 9905; 26/29 — масса 0000; 28 — скорость 5542; 30 — плюс 7772. Остальные контакты обозначены резервом.",
            NEW682,listOf(Bus(BusKind.CAN,"21","22","VDB H/L · белый/зелёный"))),
        Edition("iveco-682-blue-72069","Iveco",listOf("New 682"),"72069 · синий 16-pin OBD",2012,
            "Print 603.95.397, июль 2012, стр. 87, рис. 78. Вид со стороны кабеля, а не контактов.",
            listOf(Line(7,"K-Line","2298")),
            "4 — масса 0000; 16 — плюс 7772. Контакт 5 не назначен. Не путать с синим OBD Stralis BC2, где K-Line отсутствует.",
            NEW682,listOf(Bus(BusKind.CAN,"6","14","VDB H/L · белый/зелёный"))),
        Edition("iveco-682-seven","Iveco",listOf("New 682"),"Диагностический · 7-pin (72XXX)",2012,
            "Print 603.95.397, июль 2012, стр. 88, рис. 79. Вид со стороны кабеля; это не розетка ISO7638 прицепа.",
            listOf(Line(5,"K-Line","2298")),
            "1 — плюс 7772; 4/7 — масса 0000; 6 — плюс 8879 (обозначение +315 в оригинале, уточнить). Не соединять с тормозным разъёмом прицепа.",
            NEW682,listOf(Bus(BusKind.CAN,"2","3","VDB H/L · белый/зелёный"))),
        Edition("iveco-eurocargo-2008-cluster-partial","Iveco",listOf("Eurocargo 12–18 т (2008)"),"Диагностическая колодка · частичная схема",2008,
            "Print 603.93.853, апрель 2008, стр. 142, рис. 153. Только связь панели приборов с контактом 14; тип и остальные контакты колодки по этой странице не установлены.",
            listOf(Line(14,"Приборная панель (Cluster)","2994","Чёрный разъём B:1")),
            "На самой панели (не диагностической колодке): синий A:2 CAN-H, A:3 CAN-L, A:18 +15 (8871), A:19 масса (0000), A:20 +30 (8879). Не использовать номера A как пины диагностической колодки.",
            EUROCARGO2008),
        Edition("scania-prt-obd-secondary","Scania",listOf("P","R","T"),"Трапециевидный 16-pin · CAN",2004,
            "Вторичная таблица разъёмов: ориентировочно с 2004 г. Заводское руководство P/R/T 16:07-01 (2005) подтверждает прямую связь VCI с зелёной CAN, но не номера этих контактов. Проверять конкретное шасси.",
            emptyList(),"4 — масса кузова; 5 — сигнальная масса; 16 — плюс АКБ по вторичной таблице. K-Line не указана; не переносить с круглого разъёма.",
            SCANIA_SOCKET,listOf(Bus(BusKind.CAN,"6","14","Диагностическая CAN H/L · вторичная таблица")),SourceLevel.SECONDARY_UNCONFIRMED),
        Edition("volvo-na-2004-deutsch9","Volvo",listOf("North America — бюллетень 371/44"),"Deutsch-9 · североамериканское исполнение",2004,
            "Volvo Trucks North America, Service Bulletin 371/44, 12.2004, стр. 9 и 12. Не относится автоматически к европейским FH/FM. Конкретный модельный ряд бюллетенем в таблице не указан.",
            emptyList(),"A — масса 0Z; B — плюс 402; J — зажигание 196DR; E/H — не подключены. K-Line не указана. При отключённом питании по заводской процедуре между C/D номинально 60 Ом, если обе оконечные нагрузки подключены.",
            VOLVO_NA,listOf(Bus(BusKind.CAN,"C","D","J1939 H/L · 406C жёлтый / 407C зелёный"),
                Bus(BusKind.J1708,"F","G","J1708 A/B · 400G/401G"))),
        Edition("mb-actros-gm-2008-partial","Mercedes-Benz",listOf("Actros MP3","Actros MP2"),"GM A7 → диагностическая колодка · частичная схема",2008,
            "Manuel Carrossier, октябрь 2008, E17. Таблица контактов GM A7, а не самой колодки. Применимость по VIN проверить. Не считать номер 11 контактом диагностической розетки.",
            emptyList(),"На GM X13 (15-pin): 11 — диагностический провод серый/чёрный/белый; 12 — масса коричневая; 14 — +15 через F25-A7 10 А; 15 — +30 через F17-A7 10 А. Проверить питание и массу, затем целостность линии по схеме конкретного автомобиля при отключённом питании. Пины самой розетки этим источником не подтверждены.",
            MB_GM_2008),
        Edition("mb-actros963-gateway-partial","Mercedes-Benz",listOf("Actros MP4","Actros 963 (2011)","Arocs 964 (2011)"),"X100.16 · CGW A2 · частичная схема",2011,
            "Electronic systems Actros 963, редакция 09/2011, стр. 477, 549–550. Диагностическая колодка подключает прибор к A2 через CAN 10; расположена справа в ногах пассажира. Схема назначения отдельных пинов не получена.",
            emptyList(),"K-Line и номера CAN H/L, питания и массы данным разделом не подтверждены. Не переносить X13 старых Actros и не подключаться к внутренним CAN вместо штатной диагностической колодки.",
            MB_963),
        Edition("shacman-x6000-obd","SHACMAN",listOf("X6000"),"OBD · 16-pin · X6000",2025,
            "Учебное руководство X6000, раздел I.3, слайд 5; 2025 — год размещения. Русское руководство X6000 §1.1.2 подтверждает три из четырёх пар. Пара Cummins 2/10 указана только в учебном документе; сверить комплектацию. Полярность H/L в таблице не обозначена.",
            emptyList(),"Разъём слева от панели приборов у колен водителя. K-Line, питание и масса в этой таблице не определены. Не переносить на X3000/X5000. Не подключать трансивер к неизвестным контактам, не объединять CAN-шины.",
            X6000,listOf(Bus(BusKind.CAN,"6","14","Диагностический шлюз и телематика",500),
                Bus(BusKind.CAN,"1","9","Weichai · прямой резервный интерфейс",1000),
                Bus(BusKind.CAN,"2","10","Cummins · только соответствующая комплектация",250),
                Bus(BusKind.CAN,"3","11","TCU · прямой интерфейс",500))),
        Edition("renault-euro4-bb06021","Renault",listOf("Midlum Euro 4","Premium Distribution Euro 4","Kerax Euro 4","Lander Euro 4"),"EOBD · 16-pin · BB06021",2006,
            "Учебный документ Renault Trucks BB06021/745AN от 03.03.2006, стр. 13–14. Только архитектура Euro 4 описанных моделей. KWP на линии 851: 10,4 кбит/с, 24 В. Контакт 8 не используется в этой редакции.",
            listOf(Line(7,"KWP2000 · автономный отопитель ACH / гидравлический ретардер Intarder","851")),
            "1 — +APC (22); 4/5 — масса (1); 16 — +APIG (452). 17/18 в документе относятся к цепям оконечного резистора, не к доступным контактам 16-pin. Не подменять J1708 трансивером CAN или K-Line.",
            RENAULT_E4_200603,listOf(Bus(BusKind.CAN,"6","14","J1939 двигателя H/L · 0462/0463"),
                Bus(BusKind.J1708,"12","13","J1587-1 +/− · 0010/0011"))),
        Edition("renault-magnum-euro4-bb06052","Renault",listOf("Magnum Euro 4"),"EOBD · 16-pin · BB06052",2006,
            "Учебный документ Renault Trucks BB06052/745AN, стр. 15–16. В этой редакции KWP на 7 и дополнительная линия климата Magnum на 8. KWP 10,4 кбит/с при 24 В. Не переносить контакт 8 на другие Euro 4.",
            listOf(Line(7,"KWP2000 · автономный отопитель ACH / Intarder","851"),Line(8,"KWP · автоматический климат Magnum","041")),
            "1 — +APC (22); 4/5 — масса (1); 16 — +APIG (452). 17/18 — указанные в документе цепи резистора, не доступные контакты 16-pin. Не соединять линии KWP между собой.",
            RENAULT_E4_MAGNUM,listOf(Bus(BusKind.CAN,"6","14","J1939 двигателя H/L · 0462/0463"),
                Bus(BusKind.J1708,"12","13","J1587-1 +/− · 0010/0011")))
    )
    val makes = (editions.map{it.make}+listOf("Scania","Volvo","Renault","КамАЗ","МАЗ","SHACMAN","HOWO","FAW","Другие")).distinct()
    private val knownModels = mapOf(
        "Mercedes-Benz" to listOf("Actros MP1","Actros MP2","Actros MP3","Actros MP4","Actros MP5","Axor","Atego"),
        "Iveco" to listOf("Eurocargo Tector","Eurocargo MY2008","Stralis","Trakker","S-Way"),
        "DAF" to listOf("LF","CF65","CF75","CF85","XF","XF95","XF105","XF106"),
        "Scania" to listOf("4 series","P","G","R","S"),
        "Volvo" to listOf("FH","FM","FL","FE"),
        "Renault" to listOf("Magnum","Premium","Midlum","T","C","K"),
        "SHACMAN" to listOf("F2000","F3000","X3000","X5000","X6000"),
        "HOWO" to listOf("A7","T5G","T7H","TX"),
        "FAW" to listOf("J5","J6","J7"),
        "Foton" to listOf("Auman EST","Auman EST-M","Auman GTL"),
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
