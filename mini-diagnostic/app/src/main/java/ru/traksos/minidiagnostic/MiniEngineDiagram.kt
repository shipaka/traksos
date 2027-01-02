package ru.traksos.minidiagnostic

/**
 * Exact, manual EOBD checks for #447. A model/year is a search key only.
 * An approved engine, its emissions service and connector must all match.
 * No conversion of a J1939 route to an ISO channel or vice versa.
 */
internal data class MiniEngineDiagram private constructor(
    val vehicle: MiniSelectedRead, val label: String, val equipment: String,
    val profile: MiniObdVehicle
) {
    val step get() = MiniDriverStep.Engine(profile)
    val requirement get() = equipment +
        " Только прямой OBD-16, H6/L14, при подтверждённых ISO 15765-4 и обычных режимах OBD (ISO 15031-5)." +
        " При одной лишь поддержке WWH-OBD, UDS, K-линии или J1939 отмените опрос." +
        " После ответа на запрос поддерживаемых параметров читаем сохранённые и ожидающие коды двигателя. ABS и КПП отдельно не опрашиваются."

    fun events(plan:MiniDriverPlan, actual:MiniDriverStep.Engine):List<String> {
        require(plan.engineDiagram==this && actual==step && plan.current())
        // AutocomHome requires the exact profile event list. The chosen rule is in vehicleSelection.
        return profile.events()
    }

    companion object {
        private data class Rule(val make:String,val model:String,val years:IntRange,
                                val title:String,val detail:String,val profile:MiniObdVehicle)
        private val rules = buildList {
            fun entry(make:String,models:String,years:IntRange,title:String,note:String,ecb:Boolean=false) {
                for (model in models.split('|')) add(Rule(make,model,years,title,note,
                    if(ecb)MiniObdVehicle.DIAGRAM_250 else MiniObdVehicle.OTHER))
            }
            for(fit in MiniDiagnosticPorts.engines + MiniChassisExpansion.engines)
                add(Rule(fit.make,fit.model,fit.years,fit.title,fit.note,fit.profile))
            for(fit in MiniChassisApplications.engines)
                add(Rule(fit.make,fit.model,fit.years,fit.version,fit.check,fit.profile))
            // California 13 CCR §1968.2(g)(3.4). This covers the regulated OBD II
            // interface only. Do not select HD OBD or guess an arbitration ID width.
            fun california(make:String,models:String,unit:String,year:Int=2014) {
                val note="Только заводской грузовой вариант США, модельный год $year, $unit. "+
                    "Сверьте калифорнийскую сертификацию OBD II по §1968.2, GVWR до 14 000 lb включительно и SAE J1979 на 500 кбит/с. "+
                    "Исключить дизель, газ, гибрид, пассажирский кузов, незавершённое шасси, HD OBD и смену ЭБУ на другую версию."
                for(model in models.split('|')) add(Rule(make,model,year..year,
                    "$unit · США 500",note,MiniObdVehicle.DIAGRAM_500))
            }
            california("Chevrolet","Silverado|1500","Silverado K15 4WD · 5.3 V8")
            california("GMC","Sierra","Sierra K15 4WD · 5.3 V8")
            california("Chevrolet","Avalanche","Avalanche 1500 2WD · 5.3 V8",2009)
            california("Ford","F-150","F-150 4WD · 3.5 V6")
            california("Ford","Ranger","Ranger 2WD · 2.3 I4 · МКПП 5",2011)
            california("Dodge","Ram","Ram 1500 4WD · 5.7 V8",2009)
            california("Ram","1500","1500 4WD · 3.6 V6")
            california("Nissan","Titan","Titan 4WD · 5.6 V8")
            california("Toyota","Tundra","Tundra 4WD · 5.7 V8")
            california("Nissan","Nv","NV1500 Cargo · 4.0 V6")
            california("Chevrolet","Express","Express Cargo 2500 · база 135 дюймов · 4.8 V8")
            california("GMC","Savana","Savana Cargo 2500 · база 135 дюймов · 4.8 V8")
            california("Ford","E250|Econoline","E-250 Regular Cargo Van · 5.4 V8")
            california("Ford","E-350","E-350 Super Duty Regular Cargo Van · 5.4 V8")
            for(size in listOf("2500","3500")){
                val srw=if(size=="3500")" SRW" else ""
                california("Ram",size,"Ram $size$srw · пикап 5.7 HEMI V8 · 66RFE")
                california("Chevrolet",size,"Silverado ${size}HD$srw · пикап 6.0 V8")
                california("GMC",size,"Sierra ${size}HD$srw · пикап 6.0 V8")
            }
            california("Ford","F-250","F-250 Super Duty SRW · пикап 6.2 V8")
            california("Ford","F-350","F-350 Super Duty SRW · пикап 6.2 V8")
            add(Rule("Chevrolet","Chevy Van",2009..2009,"G2500 · 4.8 · Baytech CNG",
                "Только США, G2500 Chevy Van 2WD Cargo 4.8, 2009, заводская сертификация Baytech Dedicated CNG "+
                "A-330-0204, группа 9BYTD06.0816, Full OBD II §1968.2, J1979 на 500 кбит/с. "+
                "Подтвердить неизменённый DLC 12110250, цепи 2500/2501. Не для бензина, дизеля, иных ГБО или старых фургонов.",
                MiniObdVehicle.DIAGRAM_500))
            add(Rule("Hyundai","H350",2018..2018,"H350 · EU N1 · D4CB 110 кВт",
                "Только фургон W1/E6D1S2R1N 3500 кг, база 3435, D4CB 2.5, Евро-6b. "+
                "Проверить CoC, одобрение e9*2007/46-2015/45*6265, EOBD по 715/2007 и прямой DLC 6/14. "+
                "Профиль выведен из требований омологации. Сверить схему машины. Исключить HD, экспорт и WWH-OBD.",
                MiniObdVehicle.OTHER))
            // The bare 350 badge can also mean E-Series or Transit. No driver projection.
            add(Rule("Ford","350",2014..2014,"F-350 XLT · W3B6 · C251",
                "Только пикап США F-350 Super Duty XLT Crew Cab 4×4 SRW 6.2 V8 бензин, 2014. "+
                "Проверьте W3B6 в позициях 5–8 VIN, California OBD II §1968.2, GVWR до 14 000 lb и J1979 на 500 кбит/с. "+
                "C251 6H VDB04 и 14L VDB05. Исключить 3/11, Transit, E-350, дизель и незавершённые шасси.",
                MiniObdVehicle.DIAGRAM_500))
            california("Ford","F350XLT","F-350 Super Duty XLT SRW · пикап 6.2 V8")

            // KAMAZ training, External diagnostics, EOBD. Connector 12/13 is a separate bus.
            fun kamaz(models:String,years:IntRange,title:String,note:String) {
                entry("КамАЗ",models,years,title,"Только гражданское грузовое исполнение. "+note+
                    " Сверьте схему КАМАЗ с двигательной EOBD 6/14. Исключить круглые колодки, 12/13 EBS/ECAS, 2/10 gVCU и отдельные K-линии.")
            }
            kamaz("65806",2017..2021,"65806-002-68 · OM 457LA.V/4",
                "Только 65806-002-68 (T5) с OM 457LA.V/4 Евро-5. Подтвердить MR2/ADM3 и обычный EOBD. Не для Cummins, Р6 или иной схемы.")
            kamaz("65208",2018..2022,"65208-3902201 · OM 457LA.V/3",
                "Только К4 65208-3902201 с дизелем OM 457LA.V/3 и MR2/ADM3. Исключить Р6 и другие двигатели.")
            kamaz("65209",2018..2022,"65209-001-87 · OM 457LA.V/3",
                "Только К4 65209-001-87 S5 с дизелем OM 457LA.V/3 Евро-5 и MR2/ADM3. Не для газовых версий.")
            // Isuzu manuals describe two different CAN networks. Require the scan-tool
            // connector and separate proof of classical emissions OBD on that channel.
            fun isuzu(models:String,years:IntRange,motor:String,plug:String,detail:String) {
                entry("Isuzu",models,years,motor+" · "+plug+" · Euro 4",
                    "Только грузовое исполнение Euro 4, "+motor+" и диагностическая CAN сканера на "+plug+
                    ". "+detail+" Исключить B-79, Keyword на 7, внутреннюю CAN и отдельную колодку Yazaki. "+
                    "Если в документации есть только CAN или IDSS без обычного OBD, не запускать.")
            }
            isuzu("Forward",2008..2013,"4HK1","FU23","Проверить пару до FB24 58H/78L.")
            isuzu("Forward|FSR",2008..2009,"6HK1","FU23","Сверить руководство F/G MY2008–2009, для FSR проверить индекс шасси.")
            // F/G 0A-12/13, engine code 34. The badge alone also covers
            // other engines. FU23 is the scan tool network, not the vehicle bus.
            for(code in listOf("FRR","FTR","FTS","FVR","FVM","FVZ")){
                isuzu(code,2008..2009,"6HK1","FU23",
                    "Только индекс "+code+"34, MY2008–2009 по руководству F/G. На ЭБУ FB24 проверьте 58H/78L. "+
                    "Исключить индекс 90, отдельную межблочную сеть и колодку только для IDSS.")
            }
            // USA 300 COE: 13 CCR §1971.1(h), S7-LXJE03C/05A/12A.
            // Keep discrete manual years. No OBD-II guess from an Hino DX label.
            for(year in listOf(2014,2015,2018)){
                val chassis=if(year==2014)"XJC700/710/720/740" else "XJC700/710/720/730/740"
                add(Rule("Hino","300",year..year,"США · 155 / 195 · J05E-TP",
                    "Только американская 300 COE 155 или 195, "+chassis+", дизель J05E-TP. "+
                    "Сверьте основной разъём OBD для диагностики двигателя по §1971.1(h), SAE J1979 при 500 кбит/с, "+
                    "на ЭБУ V36H/V16L. Не подходит для 155h/195h, N04C, разъёма только DX или J1939.",
                    MiniObdVehicle.DIAGRAM_500))
            }
            isuzu("Elf|Npr|NPS",2008..2011,"4HK1","B-31","Проверить ЭБУ с J-14 и парой 58/78. Не использовать исполнение с J105.")
            isuzu("Elf|NLR|NMR",2008..2011,"4JJ1","B-31","Сверить схему 4JJ1 §1A и диагностическую пару 6/14. Не переносить подключение ЭБУ 4HK1.")
            kamaz("5490|65206|65207",2015..2022,"OM 457 LA · MR2",
                "Только К4 с дизелем Daimler OM 457 LA Евро-5 и MR2/ADM3. Исключить газ и Р6.")
            kamaz("5490 NEO дизель",2017..2022,"OM 457 LA.V/3 · MR2",
                "Только 5490-024-87 (S5) NEO, дизель OM 457 LA.V/3 и MR2/ADM3.")
            kamaz("6580|65801|65802",2016..2022,"OM 457 LA · самосвал",
                "Только самосвал К4 с дизелем OM 457 LA и MR2/ADM3. Исключить Cummins и двигатели КАМАЗ.")
            kamaz("6520|65201|6522|65221|65222|65224|65225|6560",2013..2017,"740.632-400 · EDC7",
                "Только Евро-4 с подтверждёнными 740.632-400 и Bosch EDC7. Сверьте полный индекс шасси. Исключить 740.63, М240 и К4 с OM 457.")
            fun v8(models:String,engine:String)=kamaz(models,2013..2017,engine+" · EDC7",
                "Только "+engine+" Евро-4 и Bosch EDC7. Сверьте полный индекс шасси и шильдик. Исключить М240 и Cummins.")
            v8("43118|5350","740.622-280")
            v8("43118|53504","740.662-300")
            v8("63501","740.612-320")
            v8("63501","740.602-360")
            v8("43502","740.652-260")
            kamaz("5308|53605|6540|43118|43501|43502|6520",2013..2016,"ISB 6.7 · CM2150E",
                "Только Cummins ISB6.7 Евро-4 и CM2150E с выведенной на 16-контактный разъём EOBD. Отдельная Deutsch 9 не подходит.")
            // MAN T106 p.75–77 distinguishes two sockets with the same X200 designation.
            fun man(models:String,years:IntRange,engine:String) = entry("MAN",models,years,engine+" · X200",
                "Только "+engine+" Евро-4/5. На X200 должно быть 16 контактов, HD-OBD H6 (186) и L14 (185). K3 отдельно. Не для 12-контактного X200, KWP через FFR или Euro VI.")
            man("TGA",2005..2008,"D20")
            man("TGL|TGM",2006..2013,"D08")
            man("TGS|TGX",2007..2013,"D20 / D26")
            // Euro IV/V options only. An ECB from this list cannot select VDB.
            fun iveco(models:String,engine:String) = entry("IVECO",models,2007..2013,engine+" · ECB 250",
                "Только "+engine+" Евро-4/5 с отдельной EOBD ECB 250 кбит/с. Исключить 30 контактов, VDB, Euro VI и газ.",true)
            iveco("Eurocargo|Eurocargo Euro 4/5|Eurocargo ML Tector|120E18","Eurocargo Tector")
            iveco("Stralis|Stralis AS Euro 4/5|Stralis AT/AD Euro 4/5","Stralis BC2 Cursor")
            iveco("Trakker|Trakker Euro 4/5","Trakker Cursor")
            entry("Mercedes-Benz","Atego|Atego 2",2007..2012,"Atego 2 · X13",
                "Только Atego второго поколения Евро-4/5. Сверьте X13, CAN10 диагностики 250 кбит/с. Исключить Atego 967, внутренние шины и старую круглую колодку.",true)
        }
        private val byKey = rules.groupBy { it.make to it.model }
        // Some US trucks have bare names in the reference catalog only.
        // Extend this selector with exact engine applications, never with
        // reference addresses or the full set of US-market aliases.
        private val makes = MiniTruckPicker.candidates.associateBy { it.maker }.mapValues { (brand,make) ->
            if(brand!="GMC" && brand!="Chevrolet")make else {
                val extra=MiniDiagnosticPorts.engines.filter{it.make==brand && it.model !in make.families}
                    .filter{e->MiniGmReference.rows.any{it.pick==MiniTruckPick(brand,e.model) && it.year in e.years}}
                    .map{it.model}.distinct()
                if(extra.isEmpty())make else make.copy(families=make.families+extra)
            }
        }
        fun choices(v:MiniSelectedRead):List<MiniEngineDiagram> {
            val candidates=byKey[v.make to v.model] ?: return emptyList()
            if(v.system!=null || MiniSelectedRead.truck(VehicleKind.TRUCK,makes[v.make],v.model,v.year,null)!=v ||
                v.addressedProfiles().isNotEmpty() || MiniDriverPlan.forTruck(v)!=null ||
                MiniSelectedSae.offer(v)!=null) return emptyList()
            return candidates.filter { v.year in it.years }.map {
                MiniEngineDiagram(v,"OBD · "+it.title,it.detail,it.profile)
            }
        }

        // Join only the display index. Keep the existing J1939 choice and its validation intact.
        val index:Map<TruckCandidate,List<DriverFamily>> by lazy {
            val result=MiniVerifiedNetworkChoice.index.toMutableMap()
            for ((brand,keys) in byKey.keys.groupBy { it.first }) {
                val make=result.keys.singleOrNull { it.maker==brand } ?: makes.getValue(brand)
                val families=result[make].orEmpty().toMutableList()
                for((_,model) in keys) {
                    val pos=families.indexOfFirst { it.group.exactModels==listOf(model) }
                    val old=families.getOrNull(pos)
                    val plans=MiniReadModels.years(brand,model).associateWith { year ->
                        val v=MiniSelectedRead.truck(VehicleKind.TRUCK,makes[brand],model,year,null)
                        val direct=v?.let { choices(it) }.orEmpty().map { MiniDriverPlan.byEngineDiagram(it) }
                        old?.plans?.get(year).orEmpty()+direct
                    }.filterValues { it.isNotEmpty() }
                    if(plans.isEmpty()) continue
                    val family=DriverFamily(old?.group ?: MiniVehicleSeries("diagram/$model",model,listOf(model)),plans)
                    if(pos<0)families.add(family) else families[pos]=family
                }
                if(families.isNotEmpty())result[make]=families
            }
            result
        }
    }
}
