package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream

class MiniSitrakCandidateCatalogTest {
    private val header="ecu\tprotocol\tcode\tdescription\tlocator"
    private val holdHeader="ecu\tprotocol\tcode"
    private val loc="Row 1; SPN=1045; FMI=3; DTC=7+7"
    private val rows=listOf(header,"ABS\tJ1939\t1045:3\tExample A\t"+loc,
        "ABS\tOEM\tP1234\tExample B\t"+loc,"BCU\tJ1939\t1045:3\tExample C\t"+loc)
    private val holds=listOf(holdHeader,"ABS\tOEM\tP1235")
    private fun parse(r:List<String> = rows,h:List<String> = holds)=MiniSitrakCandidateCatalog.parse(r.asSequence(),h.asSequence(),3,1,2)
    @Test fun exactScopeAndProtocolNeverFallback(){
        val d=parse()
        val j=MiniSitrakCandidateCatalog.Protocol.J1939
        val o=MiniSitrakCandidateCatalog.Protocol.OEM
        val x=d.lookup("ABS",j,"1045:3") as MiniSitrakCandidateCatalog.Match.Found
        assertEquals("Example A",x.row.description)
        assertEquals("UNSPECIFIED",x.row.variant)
        assertTrue(x.row.locator.endsWith(MiniSitrakCandidateCatalog.CREDIT))
        assertEquals("Example C",(d.lookup("BCU",j,"1045:3") as MiniSitrakCandidateCatalog.Match.Found).row.description)
        assertEquals(MiniSitrakCandidateCatalog.Match.Missing,d.lookup("BCU",o,"P1234"))
        assertEquals(MiniSitrakCandidateCatalog.Match.Invalid,d.lookup("ABS",o,"1045:3"))
        assertEquals(MiniSitrakCandidateCatalog.Match.Invalid,d.lookup("ABS",j,"P1234"))
        assertEquals(MiniSitrakCandidateCatalog.Match.Invalid,d.lookup("abs",j,"1045:3"))
        assertEquals(MiniSitrakCandidateCatalog.Match.Invalid,d.lookup("ABS",j,"1045:32"))
        assertEquals(MiniSitrakCandidateCatalog.Match.Invalid,d.lookup("ABS",j,"524288:3"))
        assertEquals(MiniSitrakCandidateCatalog.Match.Conflict,d.lookup("ABS",o,"P1235"))
        assertEquals(1,d.rowsFor("ABS",j).size)
        assertEquals(3,d.size)
        assertEquals(1,d.conflictCount)
    }
    @Test fun duplicatesConflictsAndMalformedInputsRejected(){
        listOf(rows.take(3)+rows[1],rows.take(3)+"ABS\tOEM\tP1235\tConflict\t"+loc,
            rows.dropLast(1),rows+rows.last(),rows.take(3)+"BCU\tJ1939\t524288:3\tBad\t"+loc).forEach{
            assertThrows(IllegalArgumentException::class.java){parse(it)}
        }
        assertThrows(IllegalArgumentException::class.java){parse(h=listOf(holdHeader,"ZZZ\tOEM\tP1235"))}
    }
    @Test fun invalidPackageAndOversizeInputRejectWithoutReadingOtherFiles(){
        assertThrows(IllegalArgumentException::class.java){MiniSitrakCandidateCatalog.decodePackage(byteArrayOf(1,2,3))}
        assertThrows(IllegalArgumentException::class.java){MiniSitrakCandidateCatalog.readBounded(ByteArrayInputStream(ByteArray(20)),10)}
        assertEquals(10,MiniSitrakCandidateCatalog.readBounded(ByteArrayInputStream(ByteArray(10)),10).size)
    }
}
