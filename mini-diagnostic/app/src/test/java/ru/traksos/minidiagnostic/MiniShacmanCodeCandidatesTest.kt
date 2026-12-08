package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniShacmanCodeCandidatesTest {
    @Test fun exactPairRetainsFullManufacturerKey(){
        val index=MiniShacmanCodeCandidates.bundled
        val row=index.pair("SPN 157 / FMI 4").single{it.code=="131 P0192 SPN 157 FMI 4"&&it.family=="bulletin:WEICHAI_EDC17"}
        assertEquals(row,MiniLinkedReferenceIndex.bundled.candidates(row.code).single{it.family==row.family})
        assertEquals(MiniRepairKey(row.family,row.format,row.code),MiniLinkedReferenceIndex.repairKey(row))
        assertTrue(index.manufacturer("p0192").contains(row))
        assertFalse(index.pair("SPN 157 FMI 3").contains(row))
    }
    @Test fun steeringAndMixedSourcesKeepExactTokens(){
        val index=MiniShacmanCodeCandidates.bundled
        assertTrue(index.manufacturer("00F0EC").any{it.code=="00F0EC SPN 520192 FMI 12"})
        assertTrue(index.manufacturer("B110628").any{it.code=="B110628 SPN 521317 FMI 20"})
        assertTrue(index.manufacturer("0F0EC").isEmpty())
        assertTrue(index.manufacturer("P019").isEmpty())
        assertTrue(index.pair("SPN 524288 FMI 0").isEmpty())
        assertTrue(index.pair("SPN 157 FMI 32").isEmpty())
        assertTrue(index.pair("SPN 157 FMI 4\n").isEmpty())
        assertTrue(index.pair("SPN 157 FMI 4 SID 1").isEmpty())
    }
    @Test fun numericWise11ManufacturerCodesRemainExact(){
        val index=MiniShacmanCodeCandidates.bundled
        val row=index.manufacturer("10").single{it.code=="10 SPN 1136 FMI 13"&&it.family=="bulletin:WEICHAI_WISE11_NBR_REFERENCE"}
        assertTrue(index.pair("SPN 1136 FMI 13").contains(row))
        assertFalse(index.manufacturer("010").contains(row))
        assertFalse(index.manufacturer("1").contains(row))
        assertFalse(index.pair("SPN 1136 FMI 14").contains(row))
    }
    @Test fun everyScopedCompositeRecordIsSearchable(){
        val index=MiniShacmanCodeCandidates.bundled
        val rows=TechBaseReferenceSnapshot.rows().filter{ShacmanRepairAudit.includes(it.family)}
        val suffix=Regex(" SPN ([0-9]{1,6}) FMI ([0-9]{1,2})$")
        val valid=rows.mapNotNull{row->
            val m=suffix.find(row.code)?:return@mapNotNull null
            val spn=m.groupValues[1].toInt()
            val fmi=m.groupValues[2].toInt()
            if(spn !in 0..524287||fmi !in 0..31)null else row to "SPN $spn FMI $fmi"
        }
        assertTrue(valid.isNotEmpty())
        valid.forEach{(row,key)->assertTrue(row.code+" / "+row.family,index.pair(key).contains(row))}
    }
    @Test fun ambiguousPairAndOtherBrandsNeverCollapse(){
        val a=TruckReferenceExportRow("bulletin:SHACMAN_EBS_NBR_REFERENCE","extended_dtc_spn_fmi","P0001 SPN 100 FMI 4","A","https://example.org/a","scope A")
        val b=a.copy(family="bulletin:WEICHAI_EDC17",code="P0002 SPN 100 FMI 4",description="B",scope="scope B")
        val other=a.copy(family="bulletin:OTHER")
        val index=MiniShacmanCodeCandidates(listOf(a,b,other))
        assertEquals(listOf(a,b),index.pair("SPN 100 FMI 4"))
        assertEquals(listOf(a),index.manufacturer("P0001"))
        assertTrue(index.manufacturer("P000").isEmpty())
    }
}
