package ru.traksos.minidiagnostic

import org.junit.Test

class MiniCardLookupTest {
    private val index=MiniFleetIndex.bundled
    @Test fun isuzu(){
        check(MiniIsuzuFgCodes.rows.map{it.code}.distinct().size==104)
        check(index.lookup(MiniDtcQuery(false,"6hk1 flash 227")).map{it.code}.toSet()==setOf("P0093","P1093"))
        check(index.lookup(MiniDtcQuery(false,"227")).none{it.family=="bulletin:ISUZU_FG_6HK1_0809"})
        check(MiniCardLookup.find(index,"P0087","Isuzu · Forward").any{it.description.endsWith("Flash 225")})
    }
    @Test fun engineIsolation(){
        fun caption(title:String,code:String)=miniDriverFault(MiniScanBlock("isuzu",title,listOf("Код "+code),true),0)!!
        check(caption("4HK1-TC","P0087").description.contains("4HK1"))
        check(caption("6HK1","P0087").description.contains("Flash 225"))
        check(!caption("4HK1 / 6HK1","P0087").referenceOnly)
        check(!caption("4HK10","P0087").referenceOnly)
        check(!caption("Isuzu","P0087").referenceOnly)
        val both=MiniLocalCodes.lookup(MiniDtcQuery(false,"Isuzu P0087"))!!
        check("4HK1" in both && "6HK1" in both)
        check(MiniCardLookup.obdSummary("P0087","Isuzu","6HK1")!!.contains("Flash 225"))
        check(MiniCardLookup.obdSummary("P1956","MAN")==null)
        check(MiniCardLookup.obdSummary("U1140","Mercedes-Benz")!!.contains("LF4"))
        check(MiniCardLookup.obdSummary("P0650")!=null)
        check(MiniCardLookup.obdSummary("P0650 extra")==null)
    }
    @Test fun extendedAndNetwork(){
        val batch=mutableMapOf<String,String>()
        MiniObdPowerNetwork.append{key,value->
            check(batch.put(key,value)==null)
            check(MiniCardLookup.obdSummary(key)==value)
        }
        check(batch.size==583)
        check("Несовместимость" in batch.getValue("U0315"))
        check("Недостоверные" in batch.getValue("U0415"))
        check("прицепа" in batch.getValue("U0438"))
        check("высокий" in batch.getValue("P2763") && "низкий" in batch.getValue("P2764"))
        check(listOf("U0290","U0440","P2348").none{it in batch})
        val row=MiniCardLookup.find(index,"P0900-11").single{it.family=="standard:OBD"}
        check(row.code=="P0900-11" && "сцепления" in row.description && "уточнение 11" in row.description)
        check(MiniCardLookup.find(index,"090011").none{it.family=="standard:OBD"})
    }
    @Test fun electricalCodes(){
        val batch=mutableMapOf<String,String>()
        MiniObdElectrics.append{code,label->
            check(batch.put(code,label)==null)
            check(MiniCardLookup.obdSummary(code)==label)
        }
        check(batch.size==728)
        check("изоляции" in batch.getValue("P0AA6"))
        check("канал B" in batch.getValue("P0B40"))
        check("маслонасоса" in batch.getValue("P0C1B"))
        check("Цилиндр 12" in batch.getValue("P3496"))
        check("P3498" !in batch && "P0AFE" !in batch)
    }
    @Test fun allMakes(){
        val makers=TruckCatalog.candidates.map{it.maker}.distinct()
        check(makers.isNotEmpty())
        for(make in makers){
            val vehicle=make+" · test"
            for(code in listOf("P0900","P2146","P2336","P2799","U0438","P0AA6","P0B40","P0C1B","P3496")){
                check(MiniCardLookup.find(index,code,vehicle).any{it.family=="standard:OBD"})
            }
            check(MiniCardLookup.find(index,"Код P0201",vehicle).any{it.family=="standard:OBD"})
            check(MiniCardLookup.find(index,"U0121",vehicle).any{it.family=="standard:OBD" && "ABS" in it.description})
            check(MiniCardLookup.find(index,"SPN 100 / FMI 3",vehicle).any{it.code.contains("FMI 3") || it.code.endsWith("/3")})
        }
        println("Offline lookup makers="+makers.size+" "+makers.joinToString())
        check(MiniCommonObd.rows.map{it.code}.distinct().size==2462)
        for(r in MiniCommonObd.rows)check(r in MiniCardLookup.find(index,r.code))
    }
    @Test fun actros(){
        val make="Mercedes-Benz · Actros · 2012"
        for(c in listOf("P0650","U0001","P204D","P2063","P203F","P1950","P1951","P1956","P1957")){
            val rows=MiniCardLookup.find(index,c,make)
            check(rows.any{it.family=="standard:OBD" || it.family=="bulletin:MERCEDES_NOX_V56"})
        }
        check(MiniCardLookup.find(index,"U1140",make).first().family=="bulletin:MERCEDES_NOX_LF4")
        check(MiniCardLookup.find(index,"Код 0004",make,"ECU_A1").isEmpty())
        check(MiniCardLookup.find(index,"P1956",make).first().family=="bulletin:MERCEDES_NOX_V56")
    }
    @Test fun preserveNamespaces(){
        check(MiniCardLookup.find(index,"MID 128 PID 100 FMI 1").any{it.code=="MID 128 PID 100 FMI 1"})
        check(MiniCardLookup.find(index,"SID 1 / FMI 13").any{it.code=="SID 1/13"})
        check(MiniCardLookup.find(index,"PID 1 / FMI 13").isEmpty())
        check(MiniCardLookup.find(index,"041103").all{it.code=="041103"} && MiniCardLookup.find(index,"041103").isNotEmpty())
        check(MiniCardLookup.find(index,"P0201 extra").isEmpty())
        check(MiniCardLookup.find(index,"SPN 100 / FMI 32").isEmpty())
        check(!MiniCardLookup.sameMake("bulletin:SHACMAN_EDC17","MAN"))
        check(MiniCardLookup.sameMake("bulletin:ISUZU_ECM","Isuzu · F"))
    }
}
