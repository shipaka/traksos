package ru.traksos.minidiagnostic

/**
 * Exact menu entries for the installed cable and reader. A badge narrows the
 * search only. The matching engine, market, port and service must be verified
 * on the truck. Keep evidence alongside the rules used in both selectors.
 */
internal object MiniDiagnosticPorts {
    data class Engine(val make:String,val model:String,val years:IntRange,val title:String,
                      val note:String,val profile:MiniObdVehicle,val modelUrl:String,val lineUrl:String)
    private const val AU="https://ryco.blob.core.windows.net/ryco/Files/images/RYC2154%20Jap%20Truck%20Kit%208pp.pdf#page=2"
    private const val HK6="https://pdfcoffee.com/isuzu-engine-control-system-6hk1-model-2008-2009-my-fampg-series-workshop-manual-pdf-free.html"
    private const val HK4="https://www.scribd.com/document/602130163/01-Engine-control-MG4HKED-WE-0871-9th"
    private const val JJ="https://www.manualslib.com/manual/3063786/Isuzu-N-2008-Series.html"
    private const val TGA="https://s3-eu-west-1.amazonaws.com/s4c-spareparts-tc/118/92-09-1050/DRUCKSENSOR-MAN.PDF#page=2"
    private const val X200="https://www.scribd.com/document/901941689/MAN-TGX-Electronic-Brake-System-EBS2-Wabco"
    private const val E5="https://catalog.hengst.com/en/online-catalog/product/3367200000-01/br/"
    private const val ECB="https://www.scribd.com/presentation/533025474/EURO4-Easy-MUX-EuroCargo"
    private const val W906="https://s2637a7488a19aaaf.jimcontent.com/download/version/1409577779/module/6309731481/name/Sprinter_kastenwagen_3_April_2012.pdf#page=36"
    private const val DCAN="https://www.sprinter-rv.com/wp-content/uploads/2010/09/2012-sprinter-bodybuilder.pdf#page=56"
    private const val TABLE="https://www.obdadvisor.com/wp-content/uploads/2022/07/OBD2-Protocols-List-Suggested-By-Manufacturers.pdf"
    private const val CA="https://www.law.cornell.edu/regulations/california/13-CCR-1968.2"
    private const val GM="https://www.gmupfitter.com/wp-content/uploads/2021/05/2014_HD_CK_FS_CC_012016.pdf#page=6"
    private const val VAN="https://www.gmupfitter.com/wp-content/uploads/2021/05/2015_express_cargo_specification_guide_4_10.pdf#page=12"
    private const val RAM="https://www.auto-brochures.com/makes/ram/Ram_US%20HD_2009.pdf#page=14"

    val engines=buildList {
        fun fit(make:String,keys:String,years:IntRange,title:String,check:String,profile:MiniObdVehicle,
                modelUrl:String,lineUrl:String){
            for(key in keys.split('|'))add(Engine(make,key,years,title,"Только "+title+". "+check,profile,modelUrl,lineUrl))
        }
        // A 34 and a 90 use different engine diagrams. No fallback to the
        // inter-ECU bus, the 7-pin line or a model-specific IDSS session.
        fun f(code:String,engine:String,source:String,series:String=AU) {
            val badge=code.dropLast(2)
            fit("Isuzu",badge,2008..2009,code+" · "+engine+" Евро-4",
                "Австралия, FU23. Сверьте диагностическую пару сканера до FB24 58H/78L. "+
                "Исключить разъём только для IDSS, линию 7, межблочную сеть и отдельную колодку двигателя.",
                MiniObdVehicle.OTHER,series,source)
        }
        for(code in listOf("FSD34","FVD34","FVL34","FVY34"))f(code,"6HK1",HK6)
        f("GVR34","6HK1",HK6,"https://www.donaldson.com/content/dam/donaldson/engine-hydraulics-bulk/literature/australasia/industries-markets/f111672-eng/Japanese-Truck-Filter-Guide.pdf#page=55")
        for(code in listOf("FRD90","FSS90"))f(code,"4HK1",HK4)
        for(key in listOf("NNR","NLS"))fit("Isuzu",key,if(key=="NLS")2009..2009 else 2008..2009,
            key+"85 · 4JJ1 Евро-4","Австралия, B-31. "+(if(key=="NLS")"Выпуск с 08.2009. " else "")+
            "Сверьте схему 4JJ1. Исключить B-79, 4HK1, диагностическую линию 7 и колодку только для IDSS.",
            MiniObdVehicle.OTHER,"https://www.smsdiesel.com.au/kits/isuzu-4",JJ)
        // Two unrelated MAN sockets carry the same name. The service tool
        // reports the ISO channel. A D20 or D08 designation does not set a rate.
        fun man(keys:String,unit:String,tga:Boolean){
            fit("MAN",keys,if(tga)2006..2007 else 2006..2013,unit,
                (if(tga)"D2066 Евро-4, выпуск 03.2006–08.2007. Исключить D2676. "
                else "D0836 Евро-4/5, выпуск с 07.2006. Исключить Евро VI и EEV. ")+
                "Только X200 на 16 контактов с диагностикой двигателя. Не использовать 12-контактную колодку, K3 или линию через FFR.",
                MiniObdVehicle.EU_HD_AUTO,TGA,X200)
        }
        man("H21","TGA H21 · 26 т 6×2-2 или 6×2-4 LL",true)
        man("H39","TGA H39 · 41 т 8×4 BB",true)
        man("28","TGA 28 т · H89 6×2-2 BL или H85 6×2-2 LL",true)
        man("N14|12","TGL N14 · 12 т 4×2 BL",false)
        man("N16","TGM N16 · 4×2 BL",false)
        man("18","TGM N18 · 18 т 4×2 BL",false)
        val ecb="Европа. Отдельная синяя колодка ECB, 250 кбит/с. Не для VDB, 30 контактов, Евро VI или газа."
        for(code in listOf("100E18","ML120","Tector")){
            val full=if(code=="100E18")"ML100E18" else "ML120E18"
            fit("IVECO",code,2009..2012,"Eurocargo III "+full+" · Tector 4 F4A 3,9 л 132 кВт Евро-5",
                ecb,MiniObdVehicle.DIAGRAM_250,E5,ECB)
        }
        fit("IVECO","AT410T",2007..2007,"Trakker AT-N 410T45 · 8×4 332 кВт Евро-4/5",
            "Исключить AD и 8×8. "+ecb,MiniObdVehicle.DIAGRAM_250,
            "https://www.iveco.com/-/media/IVECOdotcom/France/Press/PressKits/trakker.pdf?rev=-1#page=25",
            "https://manualplace.com/lib/iveco-euro-trakker-repair-manual-electrical-sample.pdf#page=14")
        // The 906 D-CAN rate is documented, its ID width is not inferred from
        // the engine or the internal CAN C. Require the emissions service.
        fun van(keys:String,engine:String){
            for(key in keys.split('|'))fit("Mercedes-Benz",key,2012..2012,"Sprinter W906 "+key+" CDI · "+engine,
                "Грузовой фургон ЕС по таблице 04.2012, задний привод. Сверьте штатную диагностику двигателя на D-CAN 500 кбит/с. "+
                "Исключить 14 контактов, 4×4, старую серию, внутреннюю сеть и доступ только по фирменному протоколу.",
                MiniObdVehicle.DIAGRAM_500,W906,DCAN)
        }
        van("310|510","OM 651 70 кВт")
        van("313|413|513","OM 651 95 кВт")
        van("416|516","OM 651 120 кВт")
        van("319|519","OM 642 140 кВт")
        fit("Nissan","Navara",2011..2011,"Navara D40 · 2.5 dCi 190 л.с.",
            "Грузовой пикап, 11 бит, 500 кбит/с. Не для 174 л.с. с KWP и не для V9X.",
            MiniObdVehicle.DIAGRAM_11_500,"https://xr793.com/wp-content/uploads/2022/10/2011-Nissan-Navara-UK.pdf#page=2",TABLE+"#page=120")
        fit("Land Rover","110|Defender",2011..2011,"Defender 110 Td4 · 122 л.с.",
            "Грузовой, левый руль, VIN от 760595, схема JLR 14 46 21-1E. C0040L на 6/14, 11 бит, 500 кбит/с. Не для 90 и 130.",
            MiniObdVehicle.DIAGRAM_11_500,TABLE+"#page=96",
            "https://www.scribd.com/document/1033620295/JLR-14-46-21-1E-Defender-Electric-Wiring-Diagrams-LHD-VIN-760595-Onwards")
        fit("Nissan","Cabstar",2009..2009,"Cabstar F24 · ZD30 Kai 3,0 л 150 л.с. Евро-4",
            "Режим GST по схеме двигателя ZD. Не для YD25 или NT400.",
            MiniObdVehicle.OTHER,"https://manuals.plus/m/7bc29d802f6f51277e15fc4c92e8623292c549b9c4eb5204ca2a53ba768aa9cc.pdf#page=27",
            "https://www.scribd.com/document/353245003/Manual-Nissan-Cabstar")
        fun california(make:String,keys:String,year:Int,title:String,source:String){
            fit(make,keys,year..year,title,
                "США, модельный год "+year+". Подтвердите табличку California OBD II по §1968.2, полную массу до 14 000 lb включительно и SAE J1979 на 500 кбит/с. "+
                "Исключить старые C/K, шасси без кузова, сдвоенные колёса, HD OBD, газ и смену двигателя.",
                MiniObdVehicle.DIAGRAM_500,source,CA)
        }
        california("Chevrolet","G2500",2015,"Express Cargo CG23405 RWD · 135 дюймов · бензин L20 4.8 V8 · YF5",VAN)
        california("Chevrolet","G3500",2015,"Express Cargo CG33405 RWD · 135 дюймов · бензин L20 4.8 V8 · YF5",VAN)
        val cab=" · Regular Cab E63 · кузов 8 футов · бензин 6.0 V8"
        california("Chevrolet","K2500|K2500HD",2014,"Silverado 2500HD 4×4 K209"+cab,GM)
        california("GMC","K2500",2014,"Sierra 2500HD 4×4 K209"+cab,GM)
        california("Chevrolet","K3500",2014,"Silverado 3500HD 4×4 K309"+cab,GM)
        california("Chevrolet","C-3500",2014,"Silverado 3500HD 4×2 C309"+cab,GM)
        california("Dodge","2500",2009,"Ram 2500 · пикап 5.7 HEMI V8 · 545RFE",RAM)
        california("Dodge","3500",2009,"Ram 3500 HD · Quad Cab Short Box SRW · 9900 lb · Cummins 6.7",RAM)
    }
    private val indexed=engines.groupBy{it.make to it.model}
    fun engine(v:MiniSelectedRead)=indexed[v.make to v.model]?.singleOrNull{v.year in it.years}

    data class Port(val make:String,val model:String,val years:IntRange,val code:String,
                    val title:String,val note:String,val url:String)
    private const val INTL="https://www.international.com/-/media/project/tratongroup/international/international/vehicles/resources/tem-body-builder/body-resources-media/circuit-diagrams-documents/3200_rxt_durastar_transtar_transtar_natural_gas_workstar_series_built_may_17_2010.pdf?rev=2f3faed338344885bb1775dec6140a59#page=305"
    val typeOne=buildList {
        fun port(make:String,keys:String,years:IntRange,code:String,title:String,note:String,url:String){
            for(model in keys.split('|'))add(Port(make,model,years,code,title,"США и Канада. Только "+title+". "+note,url))
        }
        port("Freightliner","Coronado",2002..2009,"CORONADO","Coronado · за водительским сиденьем",
            "Резьбовая розетка. Исключить Glider Kit (X в четвёртой позиции VIN), 122SD и заменённый жгут.",
            "https://device.report/m/bac1bf0732f50088bf94cc568b6bf642cd236715323b0456ee04c497471e7700_optim.pdf#page=7")
        port("Sterling","LT9500",2003..2009,"LT9500","LT9500 · плоское ветровое стекло",
            "Фланцевая колодка со стороны водителя. Проверьте наличие опции диагностики на C/D.",
            "https://device.report/m/7f033c8f58b733ae58bfd8100c2b928620328b9da59cb17098128a8468708e87.pdf#page=11")
        port("Mack","Vision",2000..2002,"VISION","Vision CX613 · E7 E-Tech · V-MAC III",
            "Розетка слева под панелью по Mack 8-211, рис. 859. Исключить ASET.",
            "https://manuals-free.com/uploads/files/2021-10/1634316257_mack-vmac-iii-e7-etech-wiring-schematic-and-diagrams.pdf#page=2")
        // Document 0000002842, rev 2, sheet 13.39. Only the full calendar year.
        val socket="Схема 0000002842, рис. 293. Колодка 1650 слева от рулевой колонки, C A5B(+) жёлтый, D A5B(−) зелёный."
        port("International","Transtar",2009..2009,"TRANSTAR","TranStar 8500/8600",socket,INTL)
        port("International","7400|7600",2009..2009,"WORKSTAR","WorkStar 7400/7600",socket,INTL)
    }
    private const val JP="https://www.mlit.go.jp/jidosha/content/B048.pdf#page=19"
    private const val HINO="https://g-scan.jp/wp-content/uploads/2022/02/type-car/hino-typ.pdf"
    private const val FUSO="https://g-scan.jp/wp-content/uploads/type-car/fuso-typ.pdf"
    private const val ISUZU="https://g-scan.jp/wp-content/uploads/type-car/isuzu-typ.pdf"
    // MLIT Annex 48, III 2.6.3: WWH via CAN, DoIP and J1939 are alternatives.
    // A G-scan entry establishes the vehicle and socket class only. This is
    // a workshop choice, with neither rate selected from the chassis code.
    val japan=buildList {
        fun jp(make:String,keys:String,years:IntRange,title:String,url:String,heavy:Boolean=true){
            val mass=if(heavy)"7,5" else "3,5"
            val note="Только Япония, "+title+", дизель, полная масса свыше "+mass+" т. Сверьте табличку и схему шасси. "+
                "Нужна колодка J-OBD II на 16 контактов Type B, 24 В, прямой кабель. Подтвердите SAE J1939-73, DM1/DM2, "+
                "6H/14L и одну скорость по документации машины. Запрещено подбирать скорость перебором. "+
                "При ISO 27145, DoIP, 9 контактах, парах 11/3 или 2/3 и при неизвестной линии отмените опрос."
            for(model in keys.split('|'))add(Port(make,model,years,"JP_HD",title,note,url))
        }
        val one=2021..2021
        val two=2021..2022
        val small=2022..2022
        for(key in listOf("FC","FD","FE","FG","GD"))
            jp("Hino",if(key=="FC")"Ranger|FC" else key,one,"Ranger 2PG-"+key+" · A05C-TE 177 кВт",HINO+"#page=2")
        for(code in listOf("FR1EHG","FS1EHA","SH1EDGG","SS1EKGG"))
            jp("Hino",if(code=="FR1EHG")"Profia|FR" else code.take(2),one,"Profia 2PG-"+code+" · E13C",HINO+"#page=6")
        jp("Mitsubishi Fuso","Fighter|FK",two,"Fighter 2KG-FK · 6M60",FUSO+"#page=2")
        for(key in listOf("FP","FS","FU","FV"))
            jp("Mitsubishi Fuso",if(key=="FP")"Super Great|FP" else key,two,"Super Great 2PG-"+key+" · 6R20",FUSO+"#page=3")
        jp("Mitsubishi Fuso","FE",small,"Canter 2PG-FE · 4P10",FUSO+"#page=1",false)
        for(key in listOf("CXY","CXZ","CYZ"))
            jp("Isuzu",if(key=="CXY")"Giga|CXY" else key,two,"Giga 2KG-"+key+" · 6UZ1",ISUZU+"#page=9")
        for(key in listOf("EXY","EXZ"))jp("Isuzu",key,two,"Giga 2DG-"+key+" · 6WG1",ISUZU+"#page=8")
        for(key in listOf("NHR","NKR"))jp("Isuzu",key,small,"Elf 2RG-"+key+" · 4JZ1",ISUZU+"#page=1",false)
        jp("Nissan","Atlas",small,"Atlas 2RG-APR · 4JZ1",ISUZU+"#page=18",false)
        jp("Mazda","Titan",small,"Titan 2RG-LPR · 4JZ1","https://g-scan.jp/wp-content/uploads/type-car/mazda-typ.pdf#page=6",false)
    }
    const val TITAN="Только США, Mack TD Titan с дизелем MP10 и OBD13 J1962 Type A. Отдельная J1939-15 на 3H/11L, "+
        "250 кбит/с, прямой кабель. Подтвердите DM1/DM2. Исключить Австралию, 9 контактов, ISO 6/14 и J1587 12/13."
    val sources by lazy {
        buildList {
            val units=MiniDiagnosticSources.Kind.UNITS
            val wiring=MiniDiagnosticSources.Kind.WIRING
            for(e in engines){
                add(MiniDiagnosticSources.Ref(e.make,listOf(e.model),e.years,units,e.title,e.note,e.modelUrl))
                val rates=listOf("11-250","29-250","11-500","29-500").filter(e.profile::acceptsChannel)
                add(MiniDiagnosticSources.Ref(e.make,listOf(e.model),e.years,wiring,"Диагностика двигателя · 6/14",
                    "Сверьте ISO 15765-4 и поддержку обычной диагностики. Допустимые каналы адаптера (бит и кбит/с) "+
                    rates.joinToString()+". Только после 41 00 запрашиваются 03 и 07.",e.lineUrl))
            }
            for(p in typeOne+japan){
                add(MiniDiagnosticSources.Ref(p.make,listOf(p.model),p.years,units,p.title,p.note,p.url))
                val jp=p.code=="JP_HD"
                add(MiniDiagnosticSources.Ref(p.make,listOf(p.model),p.years,wiring,
                    if(jp)"J-OBD II · §2.6.3" else "Deutsch 9 Type I",
                    if(jp)"Возможны разные протоколы. Линия и скорость требуют проверки мастером по схеме конкретного шасси."
                    else "Только при подтверждённой диагностике J1939-73. Переходник C→6 и D→14, 250 кбит/с. Не для F/G.",
                    if(jp)JP else "https://saemobilus.sae.org/standards/j193913_202408-off-board-diagnostic-connector"))
            }
            add(MiniDiagnosticSources.Ref("Mack",listOf("Titan"),2014..2016,wiring,"TD · USA139388593, рис. 32",TITAN,
                "https://device.report/m/ff3e1345d3b773f4812cd3e844febd9f3bf81687ffc7709ea2a7ef6327764851"))
            add(MiniDiagnosticSources.Ref("International",listOf("Transtar","7400","7600"),2009..2009,units,
                "IK0800351 · адреса источников, десятичные",
                "Примеры SA по комплектации. 0 двигатель, 3 КПП, 5 селектор, 11 ABS, 33 кузов, 40 дисплей, 62 ABS WABCO, 85 ACM. "+
                "Двигатель может передавать сообщения с 15 и 41. Это не перечень установленных устройств.",
                "https://static.nhtsa.gov/odi/tsbs/2024/MC-11008340-0001.pdf#page=2"))
            val w906="https://github.com/mcgyver78/WiCAN_W906/blob/w906-v1.2.0/main/autopid.c#L1596-L1615"
            val note="Только W906 316 CDI OM651 CRD3, ЕС. Пары запрос/ответ, 11 бит, 500 кбит/с на 6/14. "+
                "В источнике использован WiCAN. Открытие канала CDP+ не подтверждено, передача отключена. "
            add(MiniDiagnosticSources.Ref("Mercedes-Benz",listOf("316","Sprinter"),2016..2016,units,
                "W906 · UDS",note+"Чтение 19 02 с маской. 2D для двигателя 7E0/7E8. 0C для ESP 784/785, насоса 778/779, "+
                "радио 5D6/4F6, навигации 633/4C6. 0D для прицепа 730/4F0, панели OBF 6A5/4E5, CPA 65E/48B.",w906))
            add(MiniDiagnosticSources.Ref("Mercedes-Benz",listOf("316","Sprinter"),2016..2016,units,
                "W906 · KWP2000",note+"Чтение 18 02 FF 00. EZS 4E0/5FF, NAG2 7E1/7E9, селектор 788/789, SAM 662/4E2, "+
                "MRM 792/793, DBE 667/4E7, приборы 796/797, климат 791/4F1, SRS 6BC/4FC, дверь 6C8/4E8.",w906))
        }
    }
}
