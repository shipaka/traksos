package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class MercedesEcasComponentReferenceTest {
    @Test fun exactPartAndConnectorIsolation(){
        val e=MercedesEcasComponentReference
        assertEquals(4,e.diagrams.size)
        assertEquals(23,e.diagrams.sumOf{it.parts.size})
        assertEquals(116,e.diagrams.sumOf{it.pins.size})
        e.diagrams.forEach{assertEquals(it.pins.size,it.pins.distinctBy{p->p.connector to p.pin}.size)}
        assertEquals("A4X2",e.diagram("446 055 022 0")!!.id)
        assertEquals("A6X2",e.diagram("4460550460")!!.id)
        assertEquals("CAN1",e.diagram("4461700250")!!.id)
        assertEquals("ESAC",e.diagram("4461710040")!!.id)
        assertNull(e.diagram("4461700030"))
        assertNull(e.diagram("4461710020"))
        assertTrue(e.diagram("4460550220")!!.pins.any{it.pin==1&&it.purpose.contains("Клемма 15")})
        assertTrue(e.diagram("4460550460")!!.pins.any{it.pin==1&&it.purpose.contains("Клемма 30")})
        assertTrue(e.diagram("4461710040")!!.pins.any{it.connector=="X4"&&it.pin==1&&it.purpose.contains("Питание датчиков давления")})
        assertFalse(e.diagram("4461700250")!!.pins.any{it.connector=="X2"&&it.pin==1})
        assertTrue(e.conditionalWiring().length<7800)
        val card=MiniFullRepairCatalog.bulletin(BulletinFamily.MB_LEGACY_NR,"5041")!!
        assertTrue(card.measurements.any{it.contains("400 мВ/бар")})
        assertTrue(card.materials.any{it.url.endsWith("#page=36")})
        assertTrue(card.wiring!!.contains("4460550220"))
        assertFalse(card.originalPageReviewed)
        assertFalse(MiniFullRepairCatalog.bulletin(BulletinFamily.MB_MP4_CLCS,"11F7E3")!!.wiring!!.contains("4460550220"))
    }
}
