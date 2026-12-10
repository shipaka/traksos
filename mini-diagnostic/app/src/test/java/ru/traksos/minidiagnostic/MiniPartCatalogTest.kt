package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniPartCatalogTest {
    @Test fun referenceCountUsesRussianInflection(){
        for(n in listOf(1,21,101))assertEquals("справочный номер",miniPartCountLabel(n))
        for(n in listOf(2,3,4,22,94))assertEquals("справочных номера",miniPartCountLabel(n))
        for(n in listOf(0,5,11,12,14,25,100))assertEquals("справочных номеров",miniPartCountLabel(n))
    }
    @Test fun uniqueAndSourceScoped() {
        val rows=MiniPartCatalog.entries
        assertEquals(174,rows.size)
        assertEquals(rows.size,rows.map{it.part}.distinct().size)
        assertTrue(rows.all{it.source.startsWith("https://") && MiniPartCatalog.normalize(it.part)==it.part})
        assertEquals(60,rows.count{it.maker=="Haldex"})
    }
    @Test fun spacesLeadingZerosAndSuffixes() {
        assertEquals("0281020114",MiniPartCatalog.lookup(VehicleKind.TRUCK,"0 281 020 114").single().part)
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"281020114").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,"K055369").isEmpty())
        assertEquals("K055369V04N50",MiniPartCatalog.lookup(VehicleKind.TRAILER,"k055369v04n50").single().part)
    }
    @Test fun vehicleRoleAndSourceRemainDistinct() {
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"823008001").isEmpty())
        assertEquals(PartRole.KIT,MiniPartCatalog.lookup(VehicleKind.TRAILER,"810020001").single().role)
        assertEquals(PartRole.SLAVE,MiniPartCatalog.lookup(VehicleKind.TRAILER,"810011001").single().role)
        assertEquals(PartRole.ECU,MiniPartCatalog.lookup(VehicleKind.TRAILER,"812001101").single().role)
        assertEquals(PartEvidence.SECONDARY,MiniPartCatalog.lookup(VehicleKind.TRAILER,"35682030050").single().evidence)
    }
    @Test fun sorlTruckBrakeControllersStaySeparateFromTrailer(){
        for(part in listOf("36362010020","CM4XL-13VI EDB","CM4XL-25VI EDB","CM4XL-31VI EDB")){
            val row=MiniPartCatalog.lookup(VehicleKind.TRUCK,part).single()
            assertEquals("SORL",row.maker)
            assertEquals(PartRole.ECU,row.role)
            assertEquals(PartEvidence.OEM,row.evidence)
            assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,part).isEmpty())
        }
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"CM4XL-13VI").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRUCK,"CM4XL-23VI EDB").isEmpty())
        val raw="CM4XL-25VI EDB".toByteArray(Charsets.US_ASCII).joinToString(""){String.format(java.util.Locale.ROOT,"%02X",it.toInt() and 255)}
        assertEquals("ABS / ASR CM4XL",MiniIdentityCandidates.fromDid(VehicleKind.TRUCK,raw).exactParts.single().family)
    }
    @Test fun noPartialOrUnlistedMatch() {
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,"823008999").isEmpty())
        assertTrue(MiniPartCatalog.lookup(VehicleKind.TRAILER,"823008").isEmpty())
        assertNull(MiniPartCatalog.normalize("823\n008001"))
    }
    @Test fun asciiCandidateOnlyExactPrintable() {
        val hex="0281020114".map{String.format("%02X",it.code)}.joinToString("")
        assertEquals("EDC7UC31",MiniPartCatalog.asciiPartCandidate(VehicleKind.TRUCK,hex).single().family)
        assertTrue(MiniPartCatalog.asciiPartCandidate(VehicleKind.TRUCK,hex+"00").isEmpty())
        assertTrue(MiniPartCatalog.asciiPartCandidate(VehicleKind.TRAILER,hex).isEmpty())
    }
    @Test fun correlatedPartShowsCandidateNotPermission() {
        val hex="0281020114".map{String.format("%02X",it.code)}.joinToString("")
        val r=MiniIdentityTrace.review("0 7E8 TX 22F187\n1 7E8 RX 62F187"+hex,VehicleKind.TRUCK)
        assertTrue(r.details.any{it.contains("Кандидат по ASCII-артикулу") && it.contains("EDC7UC31")})
        val other=MiniIdentityTrace.review("0 7E8 TX 22F189\n1 7E8 RX 62F189"+hex,VehicleKind.TRUCK)
        assertFalse(other.details.any{it.contains("Кандидат по ASCII-артикулу")})
        MiniAdapterKind.entries.forEach{assertFalse(MiniAdapterPolicy.liveReadAllowed(it))}
    }
}
