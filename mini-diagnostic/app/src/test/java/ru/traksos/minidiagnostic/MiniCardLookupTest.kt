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
    @Test fun allMakes(){
        val makers=TruckCatalog.candidates.map{it.maker}.distinct()
        check(makers.isNotEmpty())
        for(make in makers){
            val vehicle=make+" · test"
            check(MiniCardLookup.find(index,"Код P0201",vehicle).any{it.family=="standard:OBD"})
            check(MiniCardLookup.find(index,"SPN 100 / FMI 3",vehicle).any{it.code.contains("FMI 3") || it.code.endsWith("/3")})
        }
        println("Offline lookup makers="+makers.size+" "+makers.joinToString())
        check(MiniCommonObd.rows.map{it.code}.distinct().size==177)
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
