package ru.traksos.minidiagnostic

/**
 * Fitment evidence and the interface are independent. In particular, an
 * approval allowing two OBD protocols never becomes an automatic CAN probe.
 * These rows use existing emissions, network and J1587 readers only.
 */
internal object MiniFleetPorts {
    private const val CARB="https://www.law.cornell.edu/regulations/california/13-CCR-1971.1"
    private const val FORD="https://www.ford.com/cmslibs/content/dam/brand_ford/en_us/brand/resources/general/pdf/guides/21Towing_Ford_SuperDuty_CC_Dec3.pdf"
    private const val FORDE="https://media.ford.com/content/dam/fordmedia/North%20America/US/product/2021/e-series/2021-E-Series-TechSpecs.pdf#page=3"
    private const val FORDDLC="https://www.fordservicecontent.com/Ford_Content/Catalog/owner_information/"
    private const val CV="https://www.international.com/-/media/Project/TratonGroup/International/International/Vehicles/Resources/Tem-Body-Builder/Body-Resources-Media/CV/International-Electrical-Systems-CV-Integration.pdf?rev=fb717e5fd70940d187cc3a341c37dc38#page=10"
    private const val RAM="https://www.ramtrucks.com/content/dam/fca-brands/na/ramtrucks/en_us/towing/Ram_LD_DT_Trailer-Tow-Weight-Chart_MY21_R1.pdf#page=2"
    private const val DLC="https://www.opusivs.com/wp-content/uploads/2023/12/DrewLinQ_Industry_Connectors_Reference_OpusBranded.pdf#page=7"
    private const val ADR="https://www.legislation.gov.au/F2023L00129/asmade/2023-02-20/text/original/pdf#page=390"
    private const val R49="https://unece.org/sites/default/files/datastore/fileadmin/DAM/trans/main/wp29/wp29regs/R049r5am2e.pdf#page=9"
    private const val JP="https://www.mlit.go.jp/jidosha/content/B048.pdf#page=19"
    private const val CN="https://www.mee.gov.cn/ywgz/fgbz/bz/bzwb/dqhjbh/dqydywrwpfbz/201807/W020180703397013304274.pdf#page=250"
    private const val EOBD="https://autogeriko.com/-----------------eobd.html"
    private const val HINO="https://www.hino.com.au/uploads/spec/hino-"
    private const val FX="https://www.isuzu.com.au/media/smbd1xek/iszs2626_next_gen_fx_series_brochure_2025_web.pdf#page=14"
    private const val FY="https://www.isuzu.com.au/news/news-articles/giant-killer-redefined-isuzu-fy-series-shakes-up-heavy-duty-race/"
    private const val FUSO="https://www.fuso.com.au/siteassets/media/documents/spec-sheets/fighter/"
    private const val VOLVO="https://pdfcoffee.com/volvo-motorpdf-pdf-free.html"
    private const val COMPAT="https://4cars.am/wp-content/uploads/2021/11/Delphi-TRUCKS.pdf"
    private const val DEUTSCH="Только основная сервисная Deutsch 9 с подтверждённой J1939-73 двигателя. "+
        "Проверить переходник C+ → 6 и D− → 14 на CDP+. Исключить F/G, H/J, RP1226, телематику и J1708."
    val engines=buildList {
        fun fit(make:String,key:String,year:Int,equipment:String,details:String,model:String,line:String,
                profile:MiniObdVehicle=MiniObdVehicle.DIAGRAM_500){
            add(MiniDiagnosticPorts.Engine(make,key,year..year,equipment,"Только "+equipment+". "+details,profile,model,line))
        }
        val hd="США, модельный год 2021. Требуется заводское исполнение California HD OBD §1971.1(h) свыше 14 000 lb "+
            "с основным разъёмом J1962 Type A, 6H/14L, ISO 15765-4 и SAE J1979 на 500 кбит/с. "+
            "Исключить J1939, J1979-2, переделки и дополнительную розетку."
        for(size in listOf("450","550","600")){
            fit("Ford",if(size=="550")"F550" else "F-"+size,2021,
                "F-"+size+" Super Duty Chassis Cab · 4×2 DRW · 6.7 V8 Diesel",
                "Не для пикапа и бензиновых моторов. "+hd,FORD,
                FORDDLC+"2021-Ford-F-250-350-450-550-600-Owners-Manual-version-2_om_EN-US_11_2020.pdf#page=20")
        }
        fit("Ford","E-450",2021,"E-450 Cutaway · DRW 176″ · 7.3 V8 Premium",
            "Бензин, GVWR 14 200 или 14 500 lb. Исключить газ. "+hd,FORDE,
            FORDDLC+"2021-Ford-E-Series-Owners-Manual-version-1_om_EN-US_12_2019.pdf#page=16")
        fit("International","CV",2022,"CV515 SFA 4×2 · 6.6 Diesel 350 hp",
            "США, 19 000 lb, California HD OBD §1971.1(h). Основной X84, цепи 2500 BU на 6 и 2501 WH на 14. "+
            "Только J1979 ISO 15765-4, 500 кбит/с. Исключить J1939, J1979-2 и шасси на 12/13.",
            "https://lynbrookvillage.gov/wp-content/uploads/2023/04/Board-Meeting-4-17-23.pdf#page=130",CV)
        for((key,engine) in listOf("Laramie" to "RFJT · 5.7 HEMI без eTorque · 7100 lb","Trx" to "RFU9 · 6.2 Supercharged · 7800 lb")){
            fit("Ram",key,2021,"1500 DT "+key+" · "+engine,
                "США, Crew Cab Short Bed 4×4 LHD, бензин. Сверьте символы 5–8 VIN, GVWR и сертификацию "+
                "California OBD II §1968.2(g)(3.4). На DLC требуется SAE J1979 по ISO 15765-4, 6H/14L, 500 кбит/с. "+
                "Не для гибридов, классического DS или вторичной сети.",RAM,
                "https://vehicleinfo.mopar.com/assets/publications/en-us/Ram/2021/1500_DT/5633293_21_DT_OM_EN_USC_DIGITAL_E4.pdf#page=112")
        }
        fit("КамАЗ","К4",2019,"К4 · 65209-001-87 S5 · OM 457LA.V/3",
            "Только дизель Евро-5 с MR2/ADM3 и обычным EOBD двигателя на 6/14 по схеме КАМАЗ. "+
            "Исключить 12/13 (шасси), 2/10 (gVCU), K-линию, газ, Р6 и другие К4.",
            "https://cdn.vestikamaza.ru/uploads/gazeta/261772.pdf#page=23",EOBD,MiniObdVehicle.OTHER)
        val ecb="Только Tector 6 205 кВт Евро-4/5 с отдельной синей ECB 6H/14L на 250 кбит/с. "+
            "Подтвердить обычный EOBD. Исключить 30 контактов, VDB, EEV и Euro VI."
        for(code in listOf("190E","190EL")){
            fit("IVECO",code,2007,"Eurocargo "+code+"28 · Tector 6",ecb,
                "https://www.donaldson.com/content/dam/donaldson/engine-hydraulics-bulk/catalogs/industries-markets/truck-bus/emea/f116002/Truck-Bus-Catalogue.pdf#page=339",
                "https://www.scribd.com/presentation/533025474/EURO4-Easy-MUX-EuroCargo",MiniObdVehicle.DIAGRAM_250)
        }
        val daily="Грузовое шасси ЕС с обычной диагностикой выбросов по ISO 15765-4, 6H/14L. Подтвердить поддержку EOBD. "+
            "Исключить 30 контактов, K-линию, WWH-OBD, VDB и иные моторы."
        for(key in listOf("35.C13","EcoDaily")){
            fit("IVECO",key,2013,"Daily V 35 C 13 · F1AE3481B 2.3 93 кВт",
                "N1 3,5 т, Евро-5. "+daily,
                "https://www.mann-filter.com/content/dam/mann-filter/communication-media/brochures-catalogs/mann-filter-catalog-cars-transporters-2024-26-interactive.pdf#page=211",
                "https://media.dometic.com/externalassets/accessories_9600000428_51927.pdf#page=3",MiniObdVehicle.OTHER)
        }
        fit("IVECO","45C17",2015,"Daily VI 45C17 · F1CFL411H 3.0 125 кВт",
            "Только Euro 5b+ OBD 5+, не HD и не F1CE3481C/K. "+daily,
            "https://www.hidria.com/assets/pdfs/Hidria-Katalog-rezervnih-delov-Spare-Parts-Catalogue-Diesel-Cold-Start-2019-2020.pdf#page=92",
            "https://hst.hortasignal.com/pdf/pdf_www/SchematyCAN_Samochody/Transmitter_01142_PodlaczenieCAN_Iveco_Daily_4gen_BL_2014_2019_PL_1.00.pdf#page=1",MiniObdVehicle.OTHER)
    }

    private data class Choice(val entry:MiniChassisServiceLines.Entry,val modelUrl:String,val lineUrl:String)
    private val choices=buildList {
        val low=CdpJ1939Route.CAN_6_14_250
        val high=CdpJ1939Route.CAN_6_14_500
        fun bind(make:String,keys:String,year:Int,scope:String,title:String,note:String,modelUrl:String,lineUrl:String,
                 routes:List<CdpJ1939Route>){
            for(key in keys.split('|')){
                val entry=MiniChassisServiceLines.Entry(make,key,year..year,scope,title,
                    "Только "+title+". "+note,routes)
                add(Choice(entry,modelUrl,lineUrl))
            }
        }
        fun round(make:String,keys:String,year:Int,tag:String,title:String,check:String,model:String,line:String,green:Boolean){
            val cable=if(green)"Зелёная Type II 500 кбит/с. Не использовать порт 250." else
                "Чёрная Type I 250 кбит/с. Не для Type II или 6 контактов."
            bind(make,keys,year,tag,title,check+" "+DEUTSCH+" "+cable,model,line,listOf(if(green)high else low))
        }
        round("International","9900i|Eagle",2017,"INTL_0508096_CD","9900i Eagle · 6×4 · Cummins ISX15",
            "США/Канада, 9900 Non-MUX. Только EPA 2016 с кодом 0508096 по бюллетеню Navistar. Не использовать ранний разъём 137.",
            "https://assets.ctfassets.net/ueyxw0p8lpyv/3E3CB5D8-7B6D-D666-DA4F-66328F807A95/e27cb2b8bf9b24fa9509848c951ce4b2/PDF_Catalog_Edmonton__AB__CAN_2022114.pdf#page=15",
            "https://static.nhtsa.gov/odi/tsbs/2024/MC-11008340-0001.pdf#page=2",true)
        round("Freightliner","FL",2001,"TYPE1_FL70","FL70 Business Class · MBE900 6.4 · Allison MD",
            "США. Только сеть по бюллетеню 54-133, рис. 13. Исключить M2 и колодку только с J1587.",
            "https://www.sierraauction.com/img/auction-images/2022/feb/2-26-22-ve-cat_01.pdf#page=25",
            "https://manualzz.com/doc/22351487/freightliner-j1939-datalink-service-bulletin",false)
        round("Sterling","LT7500",2006,"SHOP_LT7500","L-Line LT7500 · 6×4 · CAT C7 7.2 · Allison 3500",
            "США, только 300 hp. Сверить штатную проводку L-Line по схеме конкретной машины.",
            "https://assets.ctfassets.net/ueyxw0p8lpyv/45930B85-47F0-49B8-A2D1-0E386D09594F/d6144b9d67fe1deffd31e8ba321b5a46/PDF_Catalog_Midwest_Regional_Auction__USA_2026344.pdf#page=121",
            "https://drivertech.atlassian.net/wiki/spaces/SU/pages/35129180/JBUS%2BTruckPC%2BInstallation%2BWiring%2Bby%2BTruck",false)
        val emission="США. Сверить сертификацию California HD OBD по §1971.1(h)(2.5),(3.2) именно с J1939 на главном порту."
        round("Kenworth","T480",2023,"SHOP_T480","T480 2,1 м · 6×4 · PX-9 8.9 EPA 2022",
            emission+" Class 8, дизель, снизу слева от руля. Исключены T480V, газ и экспорт.",
            "https://www.rbauction.com.au/pdp/2023-kenworth-t480-5000-gal-6x4-water-truck/13694018",
            "https://kenworth.com/media/r4ed10id/kw-nmd-bbm-august-2022.pdf#page=14",true)
        round("Western Star","X-Series",2022,"SHOP_49X","49X · DD15 · DT12 · WABCO mBSP+",
            emission+" Только выпуск до 22.03.2021 включительно, схема 54-090. Скорость сети ABS не определяет скорость диагностики.",
            "https://static.nhtsa.gov/odi/tsbs/2022/MC-10208395-0001.pdf#page=18",
            "https://static.nhtsa.gov/odi/tsbs/2022/MC-10222234-0001.pdf#page=6",true)

        // The two speeds are mutually exclusive workshop selections. None is
        // sent by a model lookup. No OBD or WWH-OBD fallback in this group.
        fun workshop(make:String,keys:String,year:Int,tag:String,title:String,document:String,url:String,standard:String){
            bind(make,keys,year,"SHOP_"+tag,title,document+" По схеме этого шасси должны быть подтверждены "+
                "диагностика ДВС по SAE J1939-73 с DM1/DM2, штатная розетка на 16 контактов, 6H/14L, прямой кабель и одна скорость. "+
                "Не перебирать скорости. При ISO 27145, DoIP, неизвестной линии, отдельной сети кузова или несовпадении разъёма отмените опрос.",
                url,standard,listOf(low,high))
        }
        val au="Австралия, дизель. Сверить допуск ADR 80/04 Euro VI и вариант (b) приложения 9B, добавление 6."
        for(n in listOf("616","716","816","916")){
            val hybrid=n=="916"
            workshop("Hino","300 "+n,2026,"AU_HINO"+n,"Hino 300 "+n+" Wide "+(if(hybrid)"Hybrid N04C-WR" else "Cab N04C-WN"),
                au+" "+(if(hybrid)"Только двигатель внутреннего сгорания. Гибридная система не опрашивается." else "Исключить гибрид и узкую кабину."),
                HINO+"300-"+n+"-wide"+(if(hybrid)"-hybrid" else "")+"/#page=2",ADR)
        }
        workshop("Hino","FY",2026,"AU_FY","700 FY 3248 · E13C-BK",au,HINO+"700-fy-3248/#page=2",ADR)
        val fxNote=au+" Только 6UZ1-TCC 259 кВт, не TCN или прежний индекс 350."
        for((keys,unit) in listOf("FX series|FXD" to "FXD 170-355","FXR" to "FXR 170-355","FXL" to "FXL 260-355 6×2",
            "FXY" to "FXY 260-355 6×4","FXZ" to "FXZ 260-355 6×4")){
            workshop("Isuzu",keys,2025,"AU_"+unit.take(3),unit+" · 6UZ1-TCC",fxNote,FX,ADR)
        }
        workshop("Isuzu","FY series|FYH",2026,"AU_FYH","FYH 320-355 AT R58/R60 · 6UZ1-TCC",fxNote,FY,ADR)
        workshop("Isuzu","FYJ",2026,"AU_FYJ","FYJ 320-355 AT · 6UZ1-TCC",fxNote,FY,ADR)
        val japan="Япония. Дизель N04C, 3,5–7,5 т. Только вариант (c) J-OBD II. Колодка под рулём, проверить тип и напряжение."
        workshop("Hino","Dutro",2022,"JP_DUTRO","Dutro 2PG-XZU710M · N04C",japan,
            "https://www.truck-bank.net/modules/truck/?action=DataView&data_id=426887",JP)
        workshop("Toyota","Dyna",2022,"JP_DYNA","Dyna 2PG-XZU722 · N04C",japan,
            "https://vantra.net/inventory/31087/",JP)
        val approval="Только дизель с документированным одобрением UN R49 Euro VI, вариант (b) приложения 9B, добавление 6."
        val nz="Новая Зеландия, с 22.09.2026. "+approval+" Исключить электрические версии и прежние двигатели."
        workshop("Hyundai","Mighty|Mighty EX6",2026,"NZ_EX6","Mighty EX6 · 5995/6500 кг · D4GA17 170 PS · только 6АТ",nz,
            "https://www.centralgroup.co.nz/application/files/6917/7699/9901/Hyundai_EX6_Euro_6_Mighty.pdf#page=1",R49)
        workshop("Hyundai","Mighty EX9",2026,"NZ_EX9","Mighty EX9 · 8500 кг · D4GA17 170 PS · только 6АТ",nz,
            "https://www.centralgroup.co.nz/application/files/6917/7699/9901/Hyundai_EX6_Euro_6_Mighty.pdf#page=2",R49)
        workshop("Hyundai","Pavise",2026,"NZ_PAV","Pavise 6×2 · 6,8 л 300 PS · ZF 8АТ",nz,
            "https://www.hyundai.co.nz/hyundai-trucks-new-zealand-expands-pavise-range-with-new-6x2-configuration",R49)
        workshop("Hino","GH",2021,"HK_GH","500 GH8JP2A-UHH, GH8JR2A-UHH или GH8JS2A-UHH · J08E-WS 280 PS",
            "Гонконг, 16 т. Не для WT. "+approval,"https://www.hino.com.hk/sites/default/files/products/pdf/2021_Hino%20500_Catalogue_epdf_210331_en.pdf#page=5",R49)
        val fighter="Австралия, ADR 80/03, 6M60-CAT6 199 кВт. Исключить Euro V. "+approval
        workshop("Mitsubishi Fuso","FM",2021,"AU_FM","Fighter 1627 · 4×2 · 6МТ",
            "FM65FH6RFAH, FM65FM6RFAH, FM65FS6RFAH или FM67FS6RFAH. "+fighter,FUSO+"fighter-1627-6-speed-manual-e6.pdf#page=2",R49)
        workshop("Mitsubishi Fuso","FN",2021,"AU_FN","Fighter 2427 · 9МТ",
            "FN63FU6RFAK 6×2 либо FN62FK6RFAK, FN64FU6RFAK 6×4. "+fighter,FUSO+"fighter-2427-9-speed-manual-e6.pdf#page=2",R49)
        workshop("Isuzu","ELF 400",2026,"MX_ELF400","ELF 400 F/H/K · 4HK1-TCC 182 hp",
            "Мексика, DPD/SCR/EGR. Не использовать старую схему B-31. "+approval,
            "https://www.isuzumex.com.mx/assets/Fichas_tecnicas/ELF/ficha-tecnica-ELF-400-500-600%202026.pdf#page=2",R49)
        val cn="КНР, только местный дизель China VI GB 17691-2018, приложение FH вариант b. Исключить экспорт и газ."
        workshop("Isuzu","100P",2026,"CN_100P","Qingling QL5040XXYBUFW · 4×2 · 4KH1CN6LB",cn,
            "https://product.360che.com/m598/149507_index.html",CN)
        workshop("Isuzu","700P",2026,"CN_700P","Qingling QL5120XXYAJHA · 4×2 · 4HK1-TCG61",cn,
            "https://product.360che.com/m642/160654_index.html",CN)
        workshop("Hyundai","Mighty EX8",2026,"AU_EX8","Mighty EX8 Super Cab · 24 В · D4GB17 · 170 PS",au,
            "https://media.adtorqueedge.com/new-cars/hyundai-trucks/specs/ex8_super_euro6.pdf#page=1",ADR)
        workshop("Daewoo","Dexen",2025,"KR_DEX","Tata Daewoo Dexen 3,5/4 т · FPT ED45 4,5 л 186 л.с.",
            "Южная Корея. Исключить ISF40. "+approval,
            "https://www.tata-daewoo.com/eng/_file/TATADAEWOO_2025%20%EB%8D%94%EC%8E%88%2036P_%EC%A0%80%EC%9A%A9%EB%9F%89.pdf#page=17",R49)
        for((key,engine,source) in listOf(
            Triple("Kazet","2PG-FB · 4P10","type-car/udtrucks-typ.pdf#page=1"),
            Triple("Condor","2PG-BTS · 4HK1","type-car/udtrucks-typ.pdf#page=5"),
            Triple("Quon","2PG-CD5 · GH11","2024/06/type-car/udtrucks-typ.pdf#page=7"))){
            workshop("Ud",key,2022,"JP_"+key.uppercase(),key+" · "+engine,
                "Япония, свыше 3,5 т, только J-OBD II §2.6.3(c). Проверить напряжение и тип колодки.",
                "https://g-scan.jp/wp-content/uploads/"+source,JP)
        }
        fun chinese(make:String,keys:String,tag:String,unit:String,ref:String,year:Int=2026){
            workshop(make,keys,year,"CN_"+tag,unit,cn+" Полная масса более 3500 кг. Проверить именно GB 17691, исключить GB 18352.",
                if(ref.startsWith("https://"))ref else "https://product.360che.com/"+ref+"_index.html",CN)
        }
        chinese("FAW","Tiger|Tiger 6G","TIGER6","Tiger 6G · CA5045XXYP40K50L2E6A84 · CA4DB1A14E68","m742/185430")
        chinese("FAW","Tiger V","TIGER_V","Tiger VH · CA1040P40K62L2E6A84 · D30TCIF1","m547/136787")
        chinese("Dongfeng","Captain","CAPTAIN","Captain K5 · EQ5041XXY3CDFAC · H20-120E60","m500/125066")
        chinese("Hyundai","Xcient","XCIENT","CHM4250KPQ46WXPT · 6×4 · D6CF46E6","m455/113970")
        chinese("Dayun","CGC","V9","V9 CGC4251D6ECBN · 6×4 · WP10.5H460E62","m580/145053")
        chinese("JMC","Shunda","SHUNDA","JX1041TA6 · 3505 кг · JX4D30B6H","m477/119454")
        chinese("JMC","Carrying|Carrying Plus","CARRY","Carrying Plus JX5040XXYTSCA26 · 4490 кг · JX493ZLQ6F","m672/168050")
        chinese("JMC","Fushun","FUSHUN","спецавтомобиль JX5045XDWTJ-N6 · 4250 кг · JX4D20A6H","m759/189721",2023)
        chinese("Shacman","X9","X9","X9 SX5160TPBGP6451 · 4×2 · D40TCIF1","m557/139456")
        chinese("Beiben","V3","V3ET","V3ET ND4250BD5J7Z08 · 6×4 · WP13.560E63","https://www.yunshuren.com/product-15640.html")
        workshop("IVECO","Daily 4x4|70W",2021,"EU_70W","Daily 4×4 · 7 т · F1C 3.0 132 кВт",
            "Исключить 70C21. "+approval,"https://www.iveco.com/slovakia/collections/catalogues/Documents/nove-daily/New_Daily_4x4_IVECO_SK.pdf#page=3",R49)
        workshop("IVECO","Daily 50C",2022,"AU_50C","Daily 50C Single Cab · F1C 3.0 180EVID 132 кВт",
            "Австралия. "+approval,"https://static.iveco.com.au/download/media%2F0b4dd56c-af6b-4bae-a772-ebbfb78acf08.pdf/MY22%20Daily%20Spec%20Sheet%20A4%20-%20E6%20Daily%20Cab%20Chassis%20WEB.pdf#page=6",R49)
        workshop("IVECO","70C16",2020,"EU_70C16","Daily 70C16 H · 3 л 118 кВт 6МКПП",
            "Euro VI D. "+approval,"https://kocani.gov.mk/wp-content/uploads/2021/02/sluzben-glasnik-15.pdf#page=184",R49)
        workshop("IVECO","65",2020,"EU_65","Daily 65C18 · 3 л 132 кВт · шасси Cruiser",
            "Только по схеме исходного шасси. "+approval,
            "https://de.readkong.com/page/cruiser-preisliste-2020-cc-schmidtmeier-steinenbronn-5233919",R49)
        workshop("IVECO","340X",2018,"EU_340X","Stralis X-Way AT340X48Z · 8×4 · Cursor 11 480 л.с.",
            "Великобритания, 32 т. "+approval,
            "https://www.iveco.com/uk/-/media/Iveco---Press-Import/uk/Pdfs/2900-Versatility-key-to-Selbys-Garage-ordering-UKs-first-IVECO-Stralis-X-Way.pdf?rev=b9967843373b4c678ebb153c805a7e03#page=1",R49)
        workshop("IVECO","Daily 42S|Daily (2024+)",2026,"AU_42S","Daily 42S Van 4×2 4250 кг · F1C 3.0 132 кВт 8АТ",
            "Исключить шлюз с ограничением доступа. "+au,
            "https://www.iveco.com/au/-/media/IVECOdotcom/Australia/Products/DailyMy24/Spec-sheets/New-2026-Daily-4x2-Van-Spec-Sheet.pdf#page=5",ADR)

        // Only the J1939-13 connector option of the Australian approvals.
        // The same model with ISO 15031-3 is intentionally outside these rows.
        fun aus(make:String,key:String,year:Int,engine:String,modelUrl:String){
            val vi=year==2026
            val clause=if(vi)au else "Австралия. Только ADR 80/03 §4.1.3 Stage 2, Appendix B Annex IV §6.8, Euro V SCR."
            val wire=if(vi)ADR else "https://www.legislation.gov.au/F2006L04062/2023-02-18/2023-02-18/text/original/pdf/3#page=94"
            for((tag,rate) in listOf("I" to low,"II" to high)){
                val title=key+" · "+engine+" · Type "+tag
                val check=clause+" "+DEUTSCH+" По схеме подтвердить единственный вариант Type "+tag+" на "+rate.kbps+
                    " кбит/с. Не перебирать. Для ISO 15031-3, ISO 27145, FMS, DAVIE или другой омологации этот вариант запрещён."
                bind(make,key,year,"SHOP_AU_"+key.uppercase()+"_"+tag,title,check,modelUrl,wire,listOf(rate))
            }
        }
        val kw="https://www.kenworth.com.au/wp-content/uploads/"
        aus("Kenworth","K220",2026,"Cummins X15 Euro VI SMA",kw+"2026/03/Kenworth_K220_Brochure_v18__-_Approved.pdf#page=4")
        aus("Kenworth","T360",2023,"Cummins ISL",kw+"2025/03/T360-Drivers-Handbook-Apr-2023-Y53-1403.pdf#page=134")
        aus("Kenworth","T410",2023,"PACCAR MX-13",kw+"2025/03/T410-Series-Drivers-Handbook-Aug-2023-Y53-1404.pdf#page=133")
        aus("Kenworth","T610",2023,"Cummins X15",kw+"2025/03/T610-Series-Drivers-Handbook-Aug-2023-Y53-1402.pdf#page=129")
        aus("Mack","Metroliner",2021,"Metro-Liner · Cummins ISL 9 л 320/340/360",
            "https://tcwa.com.au/wp-content/uploads/2024/10/MackMetro-Liner-SpecSheet0921display.pdf#page=3")
        aus("Mack","Superliner",2021,"Super-Liner · MP10 16 л 540/600/685",
            "https://cmvtb-prod-media.s3.amazonaws.com/filer_public/b2/3b/b23b01d4-6a57-4cd9-804f-768e17cb1474/mack_super-liner_specsheet_0821_display.pdf#page=3")
        aus("Mack","Trident",2021,"MP8 13 л 500/535",
            "https://cmvtb-prod-media.s3.amazonaws.com/filer_public/2f/9e/2f9e1ee1-9618-4826-83e7-8734f416448f/mack_trident_2021.pdf#page=3")
        aus("Mack","Superliner",2026,"Super-Liner · MP11 17 л 600/700/780",
            "https://www.macktrucks.com.au/media/files/australia/mack-superliner-au-sellsheet-portrait-hr.pdf#page=4")
        aus("Mack","Trident",2026,"MP8 13 л eSCR 500/535",
            "https://www.macktrucks.com.au/media/files/australia/mack-trident-au-sellsheet-portrait-hr.pdf#page=4")
        chinese("Shacman","L6000","L6000","SX5189XXYVA1 · 4×2 · WP4.6NQ220E61A","https://www.yunshuren.com/range-cata-1686-15.html")
        chinese("Shacman","M6000","M6000","SX5189CCYVB481 · 4×2 · 18 т · WP7H300E68","https://www.kacheren.com/product/22_22702_2.html")
        chinese("Foton","Auman EST-A","ESTA","BJ4189Y6ADL-01 · 4×2 · X12NS6B470","https://www.jisuepc.com/announce/BJ4189Y6ADL-01/852765")
        chinese("Foton","Toano","TOANO","фургон BJ5048XXY-M5 · 4495 кг · F2.8NS6B177L","https://m.chinabuses.com/product/buses/17783.html")
        chinese("Maxus","V80","V80","SH5041XXYA7DB · 3800 кг · МКПП · SC20M139Q6","https://www.yunshuren.com/product-33114.html")
        chinese("JMC","Teshun","TESHUN","фургон JX5040XXYTHA-M6 · 3920 кг · МКПП · JX493ZLQ6","https://www.chinatruck.org/product/truck/201081.html",2019)
        workshop("IVECO","Acco",2026,"AU_ACCO","ACCO AD 8×4 Rigid · Cursor 9 · 265 кВт",
            "Выпуск с марта 2026, Euro VI Step E. "+au,
            "https://www.iveco.com/au/-/media/IVECOdotcom/Australia/Products/ACCO/SpecSheet/ACCO-8x4-360-Rigid-Spec-Sheet.pdf?rev=8c6b70e51f414de68283f77db83c055e#page=2",ADR)
        val gaz="Только грузовое исполнение с заводским Cummins ISF2.8, штатной 16-контактной колодкой двигателя, "+
            "прямым кабелем, диагностикой SAE J1939-73 на 6H/14L. Подтвердить вариант ЭБУ, DM1/DM2 и одну скорость по схеме шасси. "+
            "Исключить МИКАС, ГАЗ G21, VW, отдельную колодку ABS, K-line и режим только ISO."
        val cm="https://carmod.ru/docs/acelab/cm2220.unsupportedfw.pdf#page=1"
        bind("ГАЗ","Соболь Бизнес",2012,"SHOP_SB","ГАЗ-2752 · ISF2.8s3129T · CM2220",gaz,
            "https://detali15.ru/manual/sobol-diesel/sobol-diesel.pdf#page=11","https://www.scanmatik.ru/downloads/Scanmatik2.pdf",listOf(low,high))
        bind("ГАЗ","Соболь NN",2022,"SHOP_SB_NN","Соболь NN · заднеприводный фургон 2.8 · CM2220",
            gaz+" Требуется отдельная сверка номера E/C. Данные о ГАЗели не подтверждают распайку Соболя.",
            "https://www.autostat.ru/news/53294/",cm,listOf(low,high))
        val k="Только гражданское шасси с Cummins ISB6.7 Евро-5. Сверить табличку CM2880 и отдельную розетку двигателя. "+
            "Сверить индекс двигателя и год. Не для OBD-16, служебного порта шасси или адаптера другого типа."
        val sm="https://www.scanmatik.ru/downloads/Scanmatik2.pdf#page=75"
        round("КамАЗ","К3",2020,"SHOP_65115","К3 · самосвал 65115-6018-48 A5 · ISB6.7E5 300",k,
            "https://ak-granat.ru/shop/422109/desc/samosval-kamaz-65115-6018-48-a5-s-zadnej-razgruzkoj",sm,false)
        round("КамАЗ","43265",2020,"SHOP_43265","43265-3035-66 D5 · 4×4 · ISB6.7E5 285",k,
            "https://nrtp-kamaz33.ru/cars/seriynye-avtomobili/shassi/shassi-kamaz-43265-3035-66-d5.html",sm,false)
        round("КамАЗ","5325",2019,"SHOP_5325","5325-1002-69 G5 · ISB6.7E5 250",k,
            "https://ru.kamaz.az/%D0%BF%D1%80%D0%BE%D0%B4%D1%83%D0%BA%D1%86%D0%B8%D1%8F/%D1%88%D0%B0%D1%81%D1%81%D0%B8/item/82-%D1%88%D0%B0%D1%81%D1%81%D0%B8-kamaz-5325-1002-69-g5.html",sm,false)
        chinese("Maxus","V90","V90","SH5041XXYJ7DB · 3800 кг · 4×2 · МКПП · SC20M150.1Q6","https://www.yunshuren.com/product-80852.html")
        workshop("Foton","Auman EST-M|EST M",2026,"CO_FORCE","EST-M Force · 17 т · D6.7 Euro 6 · 286 HP",
            "Колумбия. 6690 см³, 1100 Н·м. Исключить X12, 4Manos, Super Force и Euro V. "+approval,
            "https://www.navitrans.com.co/wp-content/uploads/2026/12/Ficha-tecnica-chasis-Force-V2.pdf#page=4",R49)
    }
    val service=choices.map{it.entry}

    val sources by lazy {
        buildList {
            val unit=MiniDiagnosticSources.Kind.UNITS
            val wire=MiniDiagnosticSources.Kind.WIRING
            fun ref(make:String,keys:String,years:IntRange,kind:MiniDiagnosticSources.Kind,
                    name:String,note:String,url:String){
                add(MiniDiagnosticSources.Ref(make,keys.split('|'),years,kind,name,note,url))
            }
            ref("ГАЗ","ГАЗель NN",2021..2022,wire,"ГАЗель NN · фургон · Евро-5 · листы 10 и 13",
                "POWERTRAIN 2H/10L через XP6/12,13. Диагностическая сеть 6H/14L через XP6/10,11. "+
                "3H/11L относятся к Engineering. Выход 2/10 напрямую CDP+ не выбирает. Нет подтверждения скорости и доступа к DM1/DM2.",
                "https://www.sobolnnclub.ru/sites/default/files/docs/%D0%90%D0%BC_GAZelle_NN_furgon.pdf#page=13")
            ref("ГАЗ","ГАЗель NN",2021..2022,wire,"ГАЗель NN · бортовая · Евро-5",
                "X1/14,15 двигателя идут к XP6/12,13. Не использовать 3/11 как замену 2/10. Вывод 16 через F42/12, массы 4/5.",
                "https://www.sobolnnclub.ru/sites/default/files/docs/%D0%90%D0%BC_GAZelle_NN_bort.pdf#page=13")
            ref("JAC","N90X",2026..2026,unit,"N90X · Россия","ACPL B4.5EV160. Схему N56 или ISF3.8 не применять.",
                "https://jacrus.ru/jac-n90x")
            ref("JAC","N120X",2026..2026,unit,"N120X · Россия","ACPL B4.5EV210. Проверить шильдик ECM и фактическую проводку.",
                "https://jacrus.ru/jac-n120x")
            ref("JAC","N120L",2026..2026,unit,"N120L · Россия","Длинная база с B4.5 и 8-ступенчатой АМТ. Не переносить профиль ISF3.8.",
                "https://jacrus.ru/articles/1997")
            ref("JAC","N120X",2024..2026,wire,"LE555 или LE554 · 4003100LE556","Маркировка жгута кабины для B4.5EV210. Нужна его схема до колодки, версия ECM и скорость сети.",
                "https://www.tcrossa.ru/part/detail-4003100le556")
            ref("Volvo","NL12|Nl",1992..1996,unit,"NL12 EDC · Бразилия · самодиагностика лампой",
                "Только ранний вариант с кнопкой диагностики. При включённом зажигании нажать кнопку чтения. "+
                "Посчитать быстрые вспышки жёлтой лампы двигателя справа на панели одной серией. "+
                "Например, 14 вспышек означают код 14. Не делить на две цифры. В 1996 году проверить исполнение.",
                "https://www.scribd.com/document/412214164/manualdemanutenodecaminheseletrnicos-141203102030-conversion-gate02-pdf")
            val nl="https://www.tecnologiagps.com.br/files/Local_OBD.pdf#page=36"
            val nine="Только прямоугольная Volvo 9 (3×3), позиция 12 над бардачком по Kaptor. Не подставлять Deutsch 9 или J1708 с колодки DC. Проверить конкретную распайку."
            ref("Volvo","NL10|Nl",1996..1998,wire,"Бразилия · NL10 D10A EDC",nine,nl)
            ref("Volvo","NL12|Nl",1996..1999,wire,"Бразилия · NL12 TD123E/ES EDC",nine,nl)
            ref("Ford","350|F-350|F350XLT",2014..2014,unit,"США · F-350 Super Duty · VIN 5–8","Проверить кузов, привод и двигатель W3B6.",
                "https://content.fordpro.com/content/dam/fordpro/ca/en-ca/pdf/fleet-vehicles/vin-lookup-and-guides/VIN2014.pdf#page=2")
            ref("Ford","350|F-350|F350XLT",2014..2014,wire,"F-350 XLT · C251 · 6,2 л 4WD","Только HS-CAN на 6 и 14. Проверить исполнение DLC, не подключаться к 3/11.",
                "https://lemon-manuals.org.ua/Ford/2014/F-350%20Super%20Duty%20XLT%2C%204D%20Pickup%2C%206.2L%20Eng%20VIN%206%2C%204WD/Repair%20and%20Diagnosis%20%28Single%20Page%29/Quick%20Lookups/Wiring%20Diagrams/OEM%20Connector%20End%20Views/Data%20Link%20Connector%20%28DLC%29%20Connector%20End%20View%20%28C251%29/")
            ref("Ford","350|F-350|F350XLT",2014..2014,wire,"Ford · OBDSM1404","Сверить сертификацию OBD II и поддержку SAE J1979 по ISO 15765-4.",
                "https://www.fordservicecontent.com/Ford_Content/Catalog/OBDII/OBDSM1404.pdf#page=4")
            ref("Chevrolet","Chevy Van",2009..2009,unit,"CARB A-330-0204","Проверить маркировку Baytech G2500 4.8, 2WD Cargo и Full OBD II.",
                "https://ww2.arb.ca.gov/sites/default/files/classic/msprog/nvepb/executive_orders/EO%20Web%20Files/PC-LDT-MDV/2009/0005/pc-ldt-mdv_mdv_a-330-204__sdt--20081015.pdf")
            ref("Chevrolet","Chevy Van",2009..2009,wire,"G/H · DLC 12110250","Проверить штатный 6H 2500 TN/BK и 14L 2501 TN. Контакт 1 не использовать.",
                "https://www.gmupfitter.com/wp-content/uploads/2021/05/2009_LD_ElectricalFullSizeVans_100813.pdf#page=138")
            ref("Hyundai","H350",2018..2018,unit,"Фургон · одобрение 3HA157","Проверить N1, D4CB 110 кВт и вариант W1/E6D1S2R1N.",
                "https://typenscheinschweiz.ch/typenschein/auto/3HA157")
            ref("Hyundai","H350",2018..2018,wire,"ЕС 692/2008 · приложение XI","Только при совпадении омологации и схемы. Норма предусматривает ISO 15765-4, не определяет фактический жгут.",
                "https://eur-lex.europa.eu/eli/reg/2008/692/2013-07-01/eng/pdf#page=134")
            ref("Volvo","NL10|Nl",1996..1998,unit,"NL D10A · 9058 · 8143655",
                "Только при совпадении EDC с кнопкой 5024. Автомобиль стоит на стояночном тормозе. При уже включённом зажигании отметить индикацию, нажать кнопку примерно на 2 секунды и отпустить. "+
                "Считать вспышки. Повторять до первого кода. Не включать зажигание с зажатой кнопкой, это стирание. Контрольная колодка №28 не является портом связи.",
                "https://pt.scribd.com/doc/72699090/Manual-Sistema-EDC-NL")
            val br="На панели справа от руля. В меню ICUC выберите Informação de controle → Eventos для сохранённых событий. "+
                "В Diagnóstico выберите сокращённое имя ЭБУ для сведений о нём. Это проверка через приборную панель."
            ref("Mercedes-Benz","817|Accelo|1017|1317",2023..2023,unit,"Accelo · Бразилия · OM 924 LA",br,
                "https://pt.scribd.com/document/793590680/MANUAL-DE-OPERACAO-MBB-ACCELO-EURO-6")
            ref("Mercedes-Benz","1719|1726|2429",2023..2023,unit,"Atego · Бразилия · ICUC",br,
                "https://pt.scribd.com/document/962967257/Manual-Atego-Mercedez")
            ref("Mercedes-Benz","1719|1726|2429",2023..2023,wire,"Atego · CAN10 · X100.16",
                "Диагностическая сеть через центральный шлюз A2. Контакты 18 и 23 относятся к самому CGW B2E+. Требуется схема PE54.21 для серии 951.",
                "https://pt.scribd.com/document/929392986/01-Imersa-o-de-Produtos-MB-Bluetec6-Eletro-nica")
            ref("Scania","94|114|124|144|164|4 series|R-94|R-114",0..9999,wire,"4-я серия · круглая K1",
                "Колодка в центральном электрощите. Не использовать схему 5/9 круглого кабеля AutoPi. Сверить K/L и версию электрооборудования.",
                "https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/opisanie-komponentov-1.pdf#page=126")
            ref("Scania","450|500|580|460|590|NTG|P320B|L",2017..2026,wire,"SWS:22 · штатный OBD или специальный кабель",
                "9742A обозначает поколение электрооборудования. На стандартной трапециевидной OBD контакт 5 относится к массе. Не подключать к нему CAN. "+
                "Круглый переходник требует независимого подтверждения по схеме шасси.",
                "https://bodybuilder.scania.com/content/dam/bodybuilder/tbb-files/sws/sws-instructions/sws22en-GB.pdf#page=3")
            for((e,model,line) in choices){
                ref(e.make,e.model,e.years,unit,e.label,"Проверить исполнение. "+e.check,model)
                ref(e.make,e.model,e.years,wire,"Интерфейс · "+e.label,
                    "Документ по семейству или стандарту. Для конкретного VIN сверить протокол, контакты и скорость по схеме. "+
                    "Один сеанс только на проверенной линии. Наличие ответа DM1/DM2 не подтверждено.",line)
            }
            ref("Ford","E-450|F-450|F550|F-600",2021..2021,wire,"California HD OBD",
                "Сверить §1971.1(h), исполнение порта и режим J1979. При J1939 этот вариант не подходит.",CARB)
            ref("International","CV",2022..2022,wire,"California HD OBD","Сверить исполнение по §1971.1(h).",CARB)
            ref("Ram","Laramie|Trx",2021..2021,wire,"California OBD II","Проверить сертификацию и версию ISO 15765-4 по §1968.2(g).",
                "https://www.law.cornell.edu/regulations/california/13-CCR-1968.2")
            ref("International","9200i|9900i",2006..2007,wire,"Диагностический разъём 137 · 2024573C1",
                "Только вариант с шестью контактами. J1587 A+ 98A, B− 98C, питание C 97DL, масса E 11-GR. Не применять кабель CAN 9.",
                "https://www.international.com/-/media/Project/TratonGroup/International/International/Vehicles/Resources/Tem-Body-Builder/Body-Resources-Media/CIRCUIT-DIAGRAMS-DOCUMENTS/0000011981.pdf?rev=361a7674242044f7acc6e2abdfa34c18")
            ref("Scania","480",2012..2012,unit,"R480 · IAA 2012","Только 6×2/4 Topline CR19T, DC13 110 XPI. Сверить поколение и сеть P/G/R.",
                "https://wikibus.blob.core.windows.net/sources2376/Scania%20PRESS%20info%20-%20IAA%202012.pdf#page=4")
            ref("Scania","490",2014..2014,unit,"R490 LA4×2MNA","DC13 Евро-6 с EGR и SCR. Сверить поколение и сеть P/G/R.",
                "https://www.scania.com/content/dam/scanianoe/market/cz/experience-scania/pictures/scania-magazines/2018/magazin_klic_cz_02_2018.pdf#page=33")
            ref("Scania","R580LA6X2",2015..2015,unit,"R580 LA6×2 HNB","Только 16,35 л, 427 кВт, Евро-6. Сверить сеть P/G/R.",
                "https://www.fordonskollen.se/fordon/YAJ814")
            val fl="FL6|FL608|FL611|FL612|FL614|FL616"
            val dc="EB25 → DC/2 (A), EB26 → DC/3 (B). J1708, 9600 бит/с, J1587, EECU MID 128. Не использовать схему X01."
            ref("Volvo",fl,2000..2000,wire,"FL6 · D6B220 до сентября 2000 · группа 28",dc,VOLVO)
            ref("Volvo",fl,2000..2000,unit,"FL6 · автоматическая коробка","D6B. Проверить колодку DC на 8 контактов.",COMPAT+"#page=1264")
            ref("Volvo",fl,2000..2000,unit,"FL6 · индекс шасси","Сверить двигатель и дату выпуска по табличке.",
                "https://www.millardcatalog.com/inc/datasheet_generatesheet.php?catalog=Europe&itemCode=MF-4102&lang=en#page=31")
            ref("Volvo","FM7|FM10",1998..2001,wire,"FM7 и FM10 · группа 28 · 20 024405",dc,VOLVO)
            ref("Volvo","FM7",1998..2001,unit,"FM7 · EECU","D7C с DC на 8 контактов.",COMPAT+"#page=1288")
            ref("Volvo","FM10",1998..2001,unit,"FM10 · EECU","D10B с DC на 8 контактов.",COMPAT+"#page=1280")
            val fm="FM62R|FM64R|FM64|8X4"
            val x01="Проверить границы CHID и колодку X01, J1708 на контактах 2/3. Не переносить на другие жгуты."
            ref("Volvo",fm,2007..2007,unit,"FM 400 · Швейцария","D13A, шасси FM62R, FM64R или FM84R.","https://typenscheine.com/en/marken/volvo/fm-400")
            ref("Volvo",fm,2007..2007,wire,"20177893 · XA 107",x01,"https://cargeek.live/docs/Volvo_FH_FM_Wiring_Diagram.pdf#page=121")
            ref("Volvo",fm+"|FM104",2009..2009,unit,"FM 460 · Швейцария","Сверить модификацию шасси и двигатель D13C.","https://typenscheine.com/en/marken/volvo/fm-460")
            ref("Volvo",fm+"|FM104",2009..2009,wire,"20186030 · XA 127",x01,"https://ru.scribd.com/document/489853822/20186030-Wiring-Diagram-FM-FH-pdf")
            ref("Volvo","330",2010..2010,unit,"FM 330 · 4×2","Только FM D11C330, исключить VM.",
                "https://www.basworld.com/vehicles/used/tractorhead-volvo-fm-2010-euro5-ad-100003872")
            ref("Volvo","330",2010..2010,wire,"88956890 · XA 121",x01,
                "https://www.todomecanica.com/component/k2/download/1426_9d54eab50275dba7a08fb920a317b912.html#page=123")
            ref("IVECO","70",2021..2021,unit,"Daily 70C21 · F1C","Проверить версию ЭБУ и положительный ответ идентификации перед чтением.",
                "https://github.com/meatpiHQ/wican-fw/issues/1131")
            ref("IVECO","190E|190EL",2007..2007,unit,"Eurocargo Tector 6","Проверить индекс 28 и мощность 205 кВт. Не для 30.",
                "https://www.iveco.com/germany/-/media/Iveco---Press-Import/germany/Pdfs/PI_05-2006-230306-Euro_4-5-Motoren_fr_Eurocargo.pdf?rev=f1553528a7214694b1493ed2cbc8ccab#page=2")
            ref("Mercedes-Benz","3553",2019..2019,unit,"Arocs 3553 K","Сверить исполнение 964 и коды опций. Индекс не определяет состав блоков.",
                "https://www.blinto.de/auction/Mercedes-Benz-Arocs-3553-Bj-2019/-108138-13434/")
            ref("МАЗ","5440A|6430A|6501A|6312A",2011..2011,unit,"Только А9 · ЯМЗ-650.10","Евро-3, 303 кВт. Проверить полный индекс с окончанием А9.",
                "https://www.krasparus.ru/static/up/images/page/0014/katalog-izdelij-yamz-2011-g_.pdf#page=7")
            ref("МАЗ","6430A",2011..2011,unit,"6430А9 · EDC7.650","Исключить сценарий EDC7.530. Требуется отдельное подтверждение интерфейса.",
                "https://izh-maz.ru/data/documents/MAZ-6430.pdf#page=195")
            ref("Mercedes-Benz","817|Accelo|1017|1317",2023..2023,wire,"Accelo · Бразилия · 951.102, 104, 111",
                "16-контактная розетка под крышкой OBD на панели. Диагностическая CAN ведёт к CGW. Не переносить команды европейского Atego.",
                "https://www.mercedes-benz-trucks.com.ar/fichatecnica/Uploads/producto_315.pdf#page=28")
            ref("Mercedes-Benz","1719|1726|2429",2023..2023,wire,"Atego · Бразилия · 951",
                "16 контактов, Star Diagnosis, отдельная сеть через CGW. Сверить шасси. Пара, скорость и формат сеанса требуют проверки.",
                "https://www.mercedes-benz-trucks.com.ar/fichatecnica/Uploads/producto_317.pdf#page=41")
            ref("Daewoo","Novus",0..9999,wire,"Ultra Novus DE/DV · ABS D Basic · раздел 35, стр. 98",
                "Только для совпадающей схемы ABS D Basic. В диагностической колодке контакт 8 идёт к C1-11 (K), контакт 5 к C1-10 (L). Контакты 12 и 13 связаны с массой G102. Контакт 16 связан с лампой ABS. Подавать питание на него нельзя. Год применимости, адрес и инициализация в Mini не подтверждены.",
                "https://device.report/m/c30f64ca70676ab747f5828cab6c1f2be5971c05c3a889dabcf1cfcbea6b20f1_optim.pdf#page=96")
            ref("Daewoo","Novus",0..9999,wire,"Ultra Novus DE/DV · ABS/ASR D · раздел 34, стр. 92",
                "У варианта с ASR на схеме иная колодка блока. Контакт 8 диагностического разъёма идёт к C1-13 (LR), 5 к C1-14 (RG). Контакты 12 и 13 связаны с массой C102, контакт 16 относится к цепи лампы ABS. Назначение линий K и L для этой версии требует отдельной сверки. Не переносить нумерацию блока с D Basic.",
                "https://device.report/m/c30f64ca70676ab747f5828cab6c1f2be5971c05c3a889dabcf1cfcbea6b20f1_optim.pdf#page=90")
            ref("Daewoo","Novus",0..9999,wire,"Ultra Novus DE12TIS · двигатель · раздел 40, стр. 114",
                "Только для мотора DE12TIS с указанным жгутом. Контакт 4 колодки ABS/Keyless соединён с выводом 32 ECM, контакт 12 с G102. Отдельная кнопка диагностики связана с выводом 29. Протокол на контакте 4 по схеме не определён. Распиновка для других двигателей и машин 2021 года не подтверждена.",
                "https://device.report/m/c30f64ca70676ab747f5828cab6c1f2be5971c05c3a889dabcf1cfcbea6b20f1_optim.pdf#page=112")
            ref("MAN","F2000",0..9999,wire,"K75 · X200 MAN-cats · EDC MS5",
                "Справочно для F2000 и M2000-M по изданию K75. Для X200 на 37 контактов искать лист 81.97818.8002. Для EDC MS5 Stufe 3 без ZDR нужен лист 81.99192.2555, с ZDR — 81.99192.2556. Для Stufe 5 без ZDR нужен 81.99192.2630, с ZDR — 81.99192.2629. Сначала сверить шасси и исполнение. Применимость к M2000-L исключена из этой подборки. Адрес и инициализация остаются открытыми.",
                "https://de.scribd.com/document/469463102/E-F-2000-M2000-M-K75-11491489018-pdf")
            ref("MAN","M2000",0..9999,wire,"K75 · X200 MAN-cats · EDC MS5",
                "Справочно для F2000 и M2000-M по изданию K75. Для X200 на 37 контактов искать лист 81.97818.8002. Для EDC MS5 Stufe 3 без ZDR нужен лист 81.99192.2555, с ZDR — 81.99192.2556. Для Stufe 5 без ZDR нужен 81.99192.2630, с ZDR — 81.99192.2629. Сначала сверить шасси и исполнение. Применимость к M2000-L исключена из этой подборки. Адрес и инициализация остаются открытыми.",
                "https://de.scribd.com/document/469463102/E-F-2000-M2000-M-K75-11491489018-pdf")
        }.distinct()
    }
}
