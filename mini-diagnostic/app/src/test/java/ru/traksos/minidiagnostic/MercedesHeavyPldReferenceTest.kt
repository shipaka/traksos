package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MercedesHeavyPldReferenceTest {
    private val ref=MercedesHeavyPldReference
    @Test fun exactDiagramScopes(){
        assertSame(ref.actrosEuro3,ref.select(934,541,null,setOf("MS3")))
        assertSame(ref.actrosBlueTec,ref.select(934,542,null,setOf("MS5")))
        assertSame(ref.axorEuro3,ref.select(944,457,"944.890",setOf("MS3")))
        assertSame(ref.axorBlueTec,ref.select(940,457,"944.890",setOf("MS4")))
        assertNull(ref.select(940,457,null,setOf("MS3")))
        assertNull(ref.select(934,541,null,setOf("MS3","MS5")))
        assertNull(ref.select(933,542,null,setOf("MS5")))
        assertNull(ref.select(934,541,null,emptySet()))
        assertNull(ref.select(963,541,null,setOf("MS3")))
    }
    @Test fun separateLegendCoordinates(){
        assertEquals(41,ref.actrosEuro3.components.size)
        assertEquals(34,ref.axorEuro3.components.size)
        for(diagram in ref.diagrams)assertEquals(diagram.components.size,diagram.components.map{it.id}.toSet().size)
        assertEquals("65L",ref.actrosEuro3.components.single{it.id=="B16"}.coordinate)
        assertEquals("64L",ref.axorEuro3.components.single{it.id=="B16"}.coordinate)
        assertTrue(ref.axorEuro3.components.none{it.id=="Y12"||it.id=="Y13"})
        assertTrue(ref.actrosBlueTec.components.isEmpty())
        assertTrue(ref.axorBlueTec.components.isEmpty())
    }
    @Test fun industrialValuesNeverSelectedForTruck(){
        assertEquals(6,ref.limits("000.001","541.920").size)
        assertTrue(ref.limits("934.032","541.920").isEmpty())
        assertTrue(ref.limits("944.890","457.920").isEmpty())
        assertTrue(ref.limits("000.001","457.920").isEmpty())
        assertTrue(ref.limits(null,"541.920").isEmpty())
    }
    @Test fun actualCatalogContainsLocationWithSource(){
        val card=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"0308")!!
        assertTrue(card.checks.any{it.contains("за цилиндром 6")})
        assertTrue(card.checks.any{it.contains("за маслоотделителем")})
        assertTrue(card.materials.any{it.url.endsWith("gf0704w5045mp")})
        assertFalse(card.originalPageReviewed)
        val fan=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_MR,"0631")!!
        assertTrue(fan.materials.any{it.url.endsWith("si0715w0023a")})
        assertTrue(fan.checks.any{it.contains("1 06 31")})
    }
}
