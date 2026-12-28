package ru.traksos.minidiagnostic

import org.junit.Test

class MiniFleetIndexTest {
    @Test fun exactNamespace(){
        fun sample(code:String,format:String="spn_fmi")=TruckReferenceExportRow("test",format,code,"help","source","scope")
        val a=sample("SPN 100 FMI 3")
        val b=sample("P0123 SPN 100 FMI 3","manufacturer_dtc_spn_fmi")
        val list=listOf(a,b,sample("SPN 100 FMI 13"),sample("HEX 00100 FMI 03","manufacturer_spn_fmi"),sample("0010","literal"))
        val index=MiniFleetIndex(list)
        check(index.lookup(MiniDtcQuery(value="100",fmi="3"))==listOf(a,b))
        check(index.lookup(MiniDtcQuery(false,"p0123"))==listOf(b))
        check(index.lookup(MiniDtcQuery(false,"10")).isEmpty())
        check(index.lookup(MiniDtcQuery(false,"0010")).single()==list.last())
        check(MiniFleetIndex.network("SPN 100 / FMI 32")==null)
        check(MiniFleetIndex.network("Код 100")==null)
    }
    @Test fun fieldAdditions(){
        val idx=MiniFleetIndex.bundled
        check(MiniNoxReference.rows.size==27)
        for(code in listOf("P1950","P1951","P1956","P1957")){
            val rows=idx.lookup(MiniDtcQuery(false,code.lowercase()))
            check(rows.any{it.family=="bulletin:MERCEDES_NOX_V56"})
            check(rows.none{it.family=="bulletin:MAN_NOX_V56"})
        }
        check(idx.lookup(MiniDtcQuery(false,"P2BA7")).count{it.family.endsWith("_NOX_V56")}==2)
        check(MiniWsReference.rows.size==35 && MiniMackReference.rows.size==63)
        check(MiniLocalCodes.lookup(MiniDtcQuery(false,"WS C760"))!!.contains("температура моторного масла"))
        check(AddressedFaultProfile.ECU_98.actrosText("Код C760")!!.contains("Если"))
        check(AddressedFaultProfile.GM.actrosText("Код C760")==null)
        for(code in listOf("0004","1896","3300","3204"))check(AddressedFaultProfile.ECU_A1.actrosText("Код "+code)==null)
        check(idx.lookup(MiniDtcQuery(value="100")).any{it.family=="bulletin:MACK_ECM_2010"})
        check(idx.lookup(MiniDtcQuery(value="100",fmi="3")).none{it.format=="spn_component_only"})
        check(idx.lookup(MiniDtcQuery(value="520744",fmi="31")).any{it.format=="manufacturer_display_pair"})
    }
    @Test fun inventory(){
        check(MiniLocalCodes.lookup(MiniDtcQuery(false,"GS 0162"))!!.contains("FR/FMR"))
        check(MiniLocalCodes.lookup(MiniDtcQuery(false,"GS 162"))==null)
        val index=MiniFleetIndex.bundled
        for(row in TechBaseReferenceSnapshot.rows())check(row in index.lookup(MiniDtcQuery(false,row.code)))
        check(MiniLocalCodes.lookup(MiniDtcQuery(false,"GM 9714"))!!.contains("кабины"))
        check(MiniLocalCodes.lookup(MiniDtcQuery(false,"BS 4340"))!!.contains("колеса"))
        check(MiniLocalCodes.lookup(MiniDtcQuery(false,"COO 520"))!!.contains("топлива"))
        val row=MiniScanBlock("S6_1E","CUV",listOf("Код 104"),true,oemReference=MiniScaniaFaultReference.cuv)
        check(miniDriverFault(row,0)!!.referenceOnly)
        check(!miniDriverFault(row.copy(id="S6_00"),0)!!.referenceOnly)
    }
}
