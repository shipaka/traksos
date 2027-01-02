package ru.traksos.minidiagnostic

/**
 * A chassis badge narrows a documented reader. All sources are per installation.
 * Never use text matching, a part number or the absence of another match as a
 * reason to select a network. Year windows are candidate windows only.
 */
internal object MiniChassisApplications {
    private const val MB = "Mercedes-Benz"
    private const val DAFCAB = "https://www.dafbbi.com/-/media/files/bbi/euro-3-5/bodybuilder-guidelines/en/bbg201004en.pdf?hash=13D1B1897619456F46F7E1BB975F5813&rev=845920ead9f94afd871d8fd92dbd5539"
    private const val X13 = "https://www.scribd.com/document/591987902/1511-8410-02-01-F-102-TR"
    private const val TABLE = "https://www.mann-filter.com/mea-fr/catalogue/resultats-de-la-recherche/produit.html/hd6018_mann-filter.html"
    private const val SPRINTER_TABLE = "https://profidiag.hu/wp-content/uploads/compatibility_list/Mercedes_Smart_compatibility.pdf#page=5"
    private const val XS636 = "https://ru.scribd.com/document/823016705/5440%D1%819-3902002-%D1%80%D1%8D-osn-5440e9-%D0%BE%D0%B1%D1%89-%D1%872"
    private const val B9 = "https://delzap.ru/netcat_files/userfiles/6430V7_6430V9_5440V3_5440V5.pdf#page=31"
    private const val X13_CHECK = "Прямая колодка X13 на 16 контактов, Z3 на 6/14. Только дизель ЕС Евро-4/5. Исключить круглую колодку и Евро-6."
    private const val A100 = "Только дизель ЕС Евро-4/5 с A100 на 16 контактов. 6H/14L, провода 3783/3782 к B12/B06. Не для FMS, Евро-6 или тормозов."
    private const val ECB = "Только европейский дизель с отдельной синей колодкой ECB на 16 контактов. Исключить разъём на 30 контактов и внутреннюю сеть VDB."

    private val mp3Engines = buildMap {
        for(code in listOf("1844","1844LS","2544","2644","4144"))put(code,"OM 541 LA 320 кВт")
        for(code in listOf("2541","2641","3341","4141"))put(code,"OM 541 LA 300 кВт")
        put("2555","OM 542 LA 405 кВт")
    }
    private val mp3Years = 2009..2011
    fun isMp3(v:MiniSelectedRead):Boolean =
        v.make==MB && v.model in mp3Engines && v.year in mp3Years
    fun mp3Check(v:MiniSelectedRead):String {
        if(!isMp3(v))return ""
        return "Только Actros MP3 (XV6), серия 930–934, "+mp3Engines.getValue(v.model)+
            ", BlueTec 4/5 ЕС. На X13 нужна штатная линия 7. Не подходит для MP2 (XV7), 963 или круглой колодки."
    }
    // Keep the regulated CAN channel separate from the factory K-line read.
    val mp3Obd by lazy {
        mp3Engines.flatMap{(badge,engine)->mp3Years.map{year->
            MiniObdApplications.Application(MB,badge,year,MiniObdVehicle.EU_HD_250,
                "Только Actros MP3 (XV6) с "+engine+". "+X13_CHECK)
        }}
    }

    data class Fit(val make:String,val model:String,val years:IntRange,val version:String,
        val check:String,val profile:MiniObdVehicle,val source:String,val wiring:String)
    val engines = buildList {
        // DAF BBI 201004 p.11. When two VIC variants use the same reader,
        // the check lists both. There is no reason to ask for two scans.
        fun daf(keys:String,series:String,controller:String){
            for(model in keys.split('|')){
                val name=model.uppercase()+" · "+series
                add(Fit("DAF",model,2008..2012,name,"Только "+name+". "+A100+" Сверьте "+controller+".",
                    MiniObdVehicle.EU_HD_250,DAFCAB+"#page=13",DAFCAB+"#page=351"))
            }
        }
        val both="D358L для LF и CF65, D358 для CF75, CF85 и XF105"
        daf("Fa","LF45/55, CF65/75/85 или XF105",both)
        daf("Far|Fas|Fat|Fad","CF75/85 или XF105","D358")
        daf("Fan|Ft","LF55, CF75/85 или XF105",both)
        daf("Fag","CF75/85","D358")
        daf("Fax","CF85","D358")
        daf("Fak|FTR|Fts|Ftg|Ftp|Ftt","CF85 или XF105","D358")
        daf("Ftm","XF105","D358")
        for(code in listOf("45","55","65","75","85")){
            val full=(if(code in listOf("45","55"))"LF" else "CF")+code
            daf(code,full,if(code in listOf("75","85"))"D358" else "D358L")
        }

        fun mb(keys:String,years:IntRange,version:String){
            for(code in keys.split('|'))add(Fit(MB,code,years,version,
                "Только "+version+". "+X13_CHECK+" Не для EEV. На линиях 7 и 9 опрос не выполняется.",
                MiniObdVehicle.EU_HD_250,TABLE,X13))
        }
        mb("Actros 2|Actros MP2",2007..2008,"Actros MP2 · XV7")
        mb("Axor 2",2007..2012,"Axor II")
        mb("822|1222",2007..2009,"Atego II · OM 924 LA 160 кВт")
        mb("1622",2009..2009,"Atego II · OM 924 LA 160 кВт")
        mb("1229",2007..2009,"Atego II · OM 906 LA 210 кВт")
        mb("1829|2629",2007..2009,"Axor II · OM 906 LA 210 кВт")
        fun sprinter(model:String,year:Int,engine:String){
            val badge="Sprinter W906 · "+model+" CDI · "+engine
            add(Fit(MB,model,year..year,badge,"Только грузовой дизель "+badge+
                ". Штатная колодка на 16 контактов, 6/14. Старая колодка на 14 контактов не подходит.",
                MiniObdVehicle.SPRINTER_906,SPRINTER_TABLE,"https://diysprinter.co.uk/reference/2007-sprinter-wiring-information.pdf#page=470"))
        }
        for(year in listOf(2006,2008))sprinter("318",year,"OM 642 3,0 л")
        sprinter("515",2007,"OM 646 110 кВт")
        sprinter("316",2010,"OM 651 120 кВт")
        sprinter("518",2009,"OM 642 135 кВт")

        // Documented exhibit configurations only, not all names ending in 440.
        fun iveco(keys:String,year:Int,unit:String,trakker:Boolean){
            val label=(if(trakker)"Trakker" else "Stralis BC2")+" · "+unit
            for(code in keys.split('|'))add(Fit("IVECO",code,year..year,label,
                "Только "+label+". "+ECB,MiniObdVehicle.EU_HD_250,
                if(year==2010)"https://www.iveco.com/germany/iveco-entdecken/Pressebereich/Presseinformation/2010/IvecoaufderBauma2010" else "https://www.iveco.com/italy/-/media/Iveco---Press-Import/Pdfs/com_stampa_trasnpotec2007.pdf?rev=b60dcf9fa807443786710ea2255c3897#page=29",
                if(trakker)"https://www.scribd.com/document/831666831/E24-Trakker-Export-GB"
                else "https://pdfcoffee.com/stralis-21-pdf-free.html"))
        }
        iveco("440|Ad",2007,"AD440S45T/P SL Евро-5",false)
        iveco("190|Ad",2010,"AD190T36W/P Евро-5",true)
        iveco("340",2010,"AD340T41B/P или AT340T45 Евро-5",true)
        iveco("At",2010,"AT340T45 Евро-5",true)
        iveco("As|260",2010,"AS260S42Y/PS EEV",false)
    }

    private val byKey=engines.groupBy { it.make to it.model }
    fun find(v:MiniSelectedRead)=byKey[v.make to v.model]?.singleOrNull{v.year in it.years}

    // Selection of B or C in a registration is not proof that the Cyrillic
    // designation on the factory plate is В or С. Require the full code.
    data class Maz(val model:String,val years:IntRange,val full:String,val engine:String,val source:String){
        val scope=if(engine.startsWith("653"))"MAZ_XS636_653" else "MAZ_BDI_"+engine
        val label=full+" · ЯМЗ-"+engine
        val check="Только МАЗ-"+full+" по заводской табличке, ЯМЗ-"+engine+", "+
            (if(source==XS636)"Евро-5, Bosch EDC7UC31. Сверьте XS636 и провода 60901 на 6, 60902 на 14."
             else "Евро-4, Bosch EDC7. Сверьте розетку диагностики двигателя по рис. 3.2.1.")+
            " Нужна поддержка диагностики двигателя по J1939-73 на этой паре. Не для отдельной линии 7, ABS, телематики или круглой колодки."
    }
    val maz=buildList {
        for(base in listOf("5440","6430","6312","6501")){
            val labels=if(base=="5440" || base=="6430")listOf(base,base+"B") else listOf(base+"B")
            for(key in labels){
                add(Maz(key,2013..2017,base+"В7","6511",B9))
                add(Maz(key,2013..2017,base+"В9","651",B9))
            }
        }
        for((key,base) in mapOf("5440С9" to "5440","6430С9" to "6430","5440C" to "5440",
                "6501C" to "6501","6516" to "6516","5440" to "5440","6430" to "6430"))
            add(Maz(key,2019..2019,base+"С9","653.10",XS636))
    }

    fun scaniaSource(model:String):String? = when(model){
        "G400B","P360B","P400" -> "https://www.scania.com/content/dam/scanianoe/market/br/pdfs/Tabela-de-emiss%C3%B5es.pdf#page=9"
        "R620A" -> "https://www.scania.com/content/dam/scanianoe/market/br/pdfs/Tabela-de-emiss%C3%B5es.pdf#page=11"
        "P440" -> "https://bosch.markcom.com.br/ed_04_25_br/links/1_Eletrica/NBs_Consolidadas_Abril-Novembro-2025.pdf#page=24"
        "P480" -> "https://www.basworld.com/vehicles/used/tractorhead-scania-p-2013-euro5-ad-100006179"
        "R380LB" -> "https://www.bildelsbasen.se/sv-se/pb/S%C3%B6k/Bildelar/s1/%C3%96vrigt/LB-SCANIA/Alla/%C3%96vrigt/V%C3%A4xell%C3%A5da-Lastbil/_/ID-55622612/2292419"
        "R500L" -> "https://laga.se/visa-produkt?part=A-83220717"
        "G400LB6X2" -> "https://laga.se/visa-produkt?part=A-L1740766"
        else -> null
    }

    val sources by lazy {
        buildList {
            fun ref(make:String,models:List<String>,years:IntRange,kind:MiniDiagnosticSources.Kind,
                    header:String,detail:String,url:String){
                add(MiniDiagnosticSources.Ref(make,models,years,kind,header,detail,url))
            }
            val wiring=MiniDiagnosticSources.Kind.WIRING
            val units=MiniDiagnosticSources.Kind.UNITS
            ref("IVECO",listOf("Daily","Daily 70C21","Daily 70C","Daily (2019–2021)","Daily (2021–2024)"),
                2021..2021,units,"Daily 70C21 · F1C 3.0",
                "Только 2021 год. На 6/14 при 500 кбит/с получены ответы на чтение параметров пяти блоков. "+
                "Список ошибок запрашивается пробно после ответа конкретного блока.",
                "https://github.com/meatpiHQ/wican-fw/issues/1131")
            ref("Volvo",listOf("FM12","FH12","NH12","NH"),2000..2000,wiring,"D12C · Бразилия, TSP135717",
                "Группа 281, с. 6. Шина J1708 идёт с EB25 на DC2 (A) и с EB26 на DC3 (B). Сверить переходник для DC.",
                "https://pt.scribd.com/document/473207730/D12C-CONTROLE-MOTOR")
            ref("Volvo",listOf("FM12","FH12","NH12","NH"),2000..2000,units,"D12C · TSP134367",
                "Группа 200, с. 7. MID 128 двигателя. Примеры PID 94 и 100, SID 1–6.",
                "https://es.scribd.com/document/484757900/POTENCIA-BAJA-D12C-pdf")
            ref("Volvo",listOf("FM9","FM12","FH12"),2002..2002,wiring,"Version 2 · X01 · TSP175664",
                "XA, лист 74. Контакты 2 и 3. Дополнительные ветви A17 (144), A20 (163), A22 (203), A31 (214) и A27 (216). "+
                "Идентификация блока предшествует чтению PID 194.",
                "https://manuals-free.com/uploads/files/2023-02/1675763437_tsp175664-wiring-diagram-fm9-fm12-fh12-version2-en.pdf#page=76")
            ref("Volvo",listOf("FM9","FM12","FH12","FH16","NH12","NH"),2005..2005,wiring,"Version 2 · X01 · 20 037631",
                "XA, лист 88. Для FH и FM проверить CHID от A610059 или B411901. NH12 сверять отдельно. "+
                "A13 — КПП, A20 — иммобилайзер, A22 — FMS. Наличие зависит от комплектации.",
                "https://trucksservice.narod.ru/truck/volvo/FH12.pdf#page=90")
            val magnum=listOf("Magnum")
            ref("Renault Trucks",magnum,0..9999,wiring,"Magnum DXi · X913, J1587-1",
                "X913 на 16 контактов, 12 (+), 13 (−). X914 служит для выгрузки данных. Не выбирать CAN на этой паре. "+
                "Для опроса требуется отдельная настройка J1708 со стороны CDP+.",
                "https://www.truckspares365.co.uk/hub/wp-content/uploads/2022/08/Magnum-Dxi13-Wiring-Manual.pdf#page=135")
            ref("Renault Trucks",magnum,0..9999,units,"Magnum DXi Евро-4 · 70 153 F, C-17",
                "Для 17JE, 17RE, 17SE, 17TE. Возможные MID по комплектации и схеме J1587-1. "+
                "128 G002 двигатель, 130 G020 автоматическая КПП, 136 G005 EBS, 140 D001 панель, "+
                "144 G001 VECU, 150 G004 подвеска, 163 G025 иммобилайзер, 179 G018 FMS, 185 G051 воздух, "+
                "214 G026 сигнализация, 216 G012 свет, 223 G019 селектор, 233 G030 при SCR, 249 G003 надстройка.",
                "https://fr.scribd.com/document/373433670/Electricidad-MagnumDXi-pdf")
            ref("Renault Trucks",magnum,0..9999,units,"Magnum DXi Евро-5 · 70 200 ES, C-133",
                "Дополнительно по схеме K20 возможны 141 G100 Datamax (опция DE), 206 H014 радио на J1587-1. "+
                "У ранней магнитолы другая сеть. Не объединять Datamax и 179 G018 FMS.",
                "https://es.scribd.com/document/463917058/magnum-dxi-euro-5-pdf")
            ref("Renault Trucks",magnum,0..9999,wiring,"Magnum DXi · выводы блоков, раздел F",
                "Номера со стороны блоков. G002 A34/A33, G020 A3/A7 только 150GU/GV/GW, G005 X3-6/X3-3, "+
                "G001 PC2/PC1, G004 X2-11/X2-1, G030 20/31. Это не выводы на диагностическом разъёме.",
                "https://fr.scribd.com/document/939624430/BUS-J1939-J1587")
            for(e in engines){
                ref(e.make,listOf(e.model),e.years,units,e.version,e.check,e.source)
                ref(e.make,listOf(e.model),e.years,wiring,"Диагностика двигателя · 6/14",
                    "Прямой кабель. Адаптер проверяет канал и ответ на 01 00 перед чтением ошибок. "+
                    (if(e.profile==MiniObdVehicle.SPRINTER_906)"W906, 11 бит, 500 кбит/с." else "Только 250 кбит/с."),e.wiring)
            }
            for((badge,engine) in mp3Engines){
                ref(MB,listOf(badge),mp3Years,units,"Actros · "+engine,
                    "Сверьте XV6, двигатель и исполнение BlueTec. Такие индексы встречаются на нескольких поколениях.",TABLE)
                ref(MB,listOf(badge),mp3Years,wiring,"Actros MP3 · X13",
                    "Контакт 7 для фирменной диагностики. На 6/14 отдельный канал EOBD двигателя через Z3. Контакт 9 не используем.",X13)
            }
            for(row in maz)ref("МАЗ",listOf(row.model),row.years,wiring,row.label,row.check,row.source)
        }
    }
}
