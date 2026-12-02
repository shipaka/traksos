package ru.traksos.minidiagnostic

import java.util.Locale
import org.junit.Assert.*
import org.junit.Test

class MiniIdentityPeerAssessmentTest {
    private fun hex(s:String)=s.toByteArray(Charsets.US_ASCII).joinToString(""){String.format(Locale.ROOT,"%02X",it.toInt() and 255)}
    @Test fun supplierTextNeverEliminatesSharedCatalogCandidates(){
        val values=mapOf(IdentityDid.PART to hex("4801020630"),IdentityDid.SUPPLIER to hex("WABCO"),
            IdentityDid.HW to "0102",IdentityDid.SW to "0304")
        val r=MiniIdentityPeerAssessments.assess(VehicleKind.TRAILER,values,true)
        assertEquals(MiniIdentityEvidenceState.CATALOG_CANDIDATES,r.state)
        assertTrue(r.missing.isEmpty())
        assertEquals(MiniIdentityPeerAssessment.SupplierComparison.TEXT_MATCH,r.supplierComparison)
        assertEquals(setOf("zf-tebs-e","vie-tebs","vie-tebs-subsystem"),r.candidates.families.map{it.targetId}.toSet())
    }
    @Test fun numericSupplierOrConflictCannotConfirmManufacturer(){
        val values=mapOf(IdentityDid.PART to hex("810011001"),IdentityDid.SUPPLIER to hex("1234"))
        val r=MiniIdentityPeerAssessments.assess(VehicleKind.TRAILER,values,true)
        assertNull(r.supplierText)
        assertEquals(MiniIdentityPeerAssessment.SupplierComparison.NOT_COMPARABLE,r.supplierComparison)
        assertEquals(setOf("haldex-eb1","haldex-eb2"),r.candidates.families.map{it.targetId}.toSet())
        assertEquals(2,r.missing.size)
        val conflict=MiniIdentityPeerAssessments.assess(VehicleKind.TRAILER,values,false)
        assertEquals(MiniIdentityEvidenceState.INCONSISTENT,conflict.state)
        assertTrue(conflict.candidates.families.isEmpty())
    }
    @Test fun unknownPartAndSupplierRemainUnresolved(){
        val r=MiniIdentityPeerAssessments.assess(VehicleKind.TRAILER,
            mapOf(IdentityDid.PART to hex("99999999999"),IdentityDid.SUPPLIER to hex("Tepsee")),true)
        assertEquals(MiniIdentityEvidenceState.NO_CATALOG,r.state)
        assertEquals("Tepsee",r.supplierText)
        assertTrue(r.candidates.exactParts.isEmpty()&&r.candidates.families.isEmpty())
    }
    @Test fun traceDoesNotCombineDidsAcrossPeers(){
        val s="0 7E8 TX 22F187\n1 7E8 RX 62F187"+hex("4801020630")+
            "\n2 7E9 TX 22F18A\n3 7E9 RX 62F18A"+hex("WABCO")
        val r=MiniIdentityTrace.review(s,VehicleKind.TRAILER)
        val b=r.details.indexOfFirst{it.startsWith("Адрес 7E9")}
        assertTrue(b>0)
        assertFalse(r.details.take(b).any{it.contains("текстовое поле поставщика")})
        assertFalse(r.details.drop(b).any{it.startsWith("Кандидат семейства:")})
        assertTrue(r.details.drop(b).any{it.contains("Недостающие поля")&&it.contains("F187")})
    }
}
