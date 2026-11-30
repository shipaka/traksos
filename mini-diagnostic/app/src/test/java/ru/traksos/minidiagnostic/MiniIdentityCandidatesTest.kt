package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniIdentityCandidatesTest {
    private fun hex(s:String)=s.toByteArray(Charsets.US_ASCII).joinToString(""){String.format(java.util.Locale.ROOT,"%02X",it.toInt() and 255)}
    private fun candidates(s:String,kind:VehicleKind=VehicleKind.TRAILER)=MiniIdentityCandidates.fromDid(kind,hex(s))
    @Test fun allSharedManufacturerAndRevisionCandidatesPreserved(){
        for(part in listOf("4801020630","4801020640")){
            val r=candidates(part)
            assertEquals(setOf("zf-tebs-e","vie-tebs","vie-tebs-subsystem"),r.families.map{it.targetId}.toSet())
            assertTrue(r.reportLines().any{it.contains("неоднозначны")})
            assertTrue(r.families.all{it.source.startsWith("https://")})
        }
        assertEquals(setOf("haldex-eb1","haldex-eb2"),candidates("810011001").families.map{it.targetId}.toSet())
    }
    @Test fun exactPartAndBaseFamilyAreDistinct(){
        val r=candidates("K055369V04N50")
        assertEquals("K055369V04N50",r.exactParts.single().part)
        assertEquals("kb-g22",r.families.single().targetId)
        val unlisted=candidates("K211212V01N49")
        assertTrue(unlisted.exactParts.isEmpty())
        assertEquals("kb-itebs-x",unlisted.families.single().targetId)
        assertTrue(candidates("ES2060").families.isEmpty())
        assertEquals("sorl-research",candidates("35682030050").families.single().targetId)
    }
    @Test fun noPaddingWrongVehicleOrMalformedNumber(){
        for(p in listOf(" 4801020630","4801020630 ","480--1020630","4801020630\u0000","4801020699","K211214","k211212")){
            val r=candidates(p)
            assertTrue(p,r.exactParts.isEmpty()&&r.families.isEmpty())
        }
        assertTrue(candidates("4801020630",VehicleKind.TRUCK).families.isEmpty())
        assertEquals("EDC7UC31",candidates("0281020114",VehicleKind.TRUCK).exactParts.single().family)
    }
    @Test fun correlatedTraceOnlyAndNoCrossPeerAttribution(){
        val a="0 7E8 TX 22F187\n1 7E8 RX 62F187"+hex("4801020630")
        val b="2 7E9 TX 22F187\n3 7E9 RX 62F187"+hex("K211212")
        val r=MiniIdentityTrace.review(a+"\n"+b,VehicleKind.TRAILER)
        val split=r.details.indexOfFirst{it.startsWith("Адрес 7E9")}
        assertTrue(split>0)
        assertTrue(r.details.take(split).any{it.contains("VIE / ТСР")})
        assertFalse(r.details.drop(split).any{it.contains("VIE / ТСР")})
        assertTrue(r.details.drop(split).any{it.contains("iTEBS X")})
        val conflict=MiniIdentityTrace.review(a+"\n2 7E8 TX 22F187\n3 7E8 RX 62F187"+hex("K211212"),VehicleKind.TRAILER)
        assertFalse(conflict.details.any{it.startsWith("Кандидат семейства:")})
    }
}
