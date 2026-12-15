package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSharedTechBaseMaterialTest {
    private val svg="<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 640 330\"><path d=\"M1 1h2\"/></svg>"
    @Test fun onlyLocalVectorMarkup() {
        assertTrue(MiniSharedTechBaseMaterialRules.validVector(svg))
        assertFalse(MiniSharedTechBaseMaterialRules.validVector(svg.replace("</svg>","<image href=\"https://example.test/a\"/></svg>")))
        assertFalse(MiniSharedTechBaseMaterialRules.validVector(svg.replace("</svg>","<foreignObject/></svg>")))
        assertFalse(MiniSharedTechBaseMaterialRules.validVector(svg.replace("<svg ","<svg onload=\"run()\" ")))
    }
    @Test fun detailedCardNeedsNetworkAndUnexpiredEntitlement() {
        assertTrue(miniSharedCanShow(true,true,2000,1999))
        assertFalse(miniSharedCanShow(false,true,2000,1999))
        assertFalse(miniSharedCanShow(true,false,2000,1999))
        assertFalse(miniSharedCanShow(true,true,2000,2000))
    }
    @Test fun capturedCodeIsASelectorHintNotADecode() {
        assertEquals("40F0E3",MiniSharedTechBaseMaterialRules.capturedCode(" 40F0E3 "))
        assertNull(MiniSharedTechBaseMaterialRules.capturedCode("FAULT"))
        assertNull(MiniSharedTechBaseMaterialRules.capturedCode("SPN 101 FMI 3"))
        assertEquals(3,MiniSharedPowerShiftNode.entries.map{it.materialId}.distinct().size)
        assertEquals("mercedes-actros-mp4-powershift-b505-oil-temperature",MiniSharedPowerShiftNode.B505.materialId)
    }
    @Test fun parametersRequireConditions() {
        assertEquals("3",MiniSharedMaterialParameter("Разъём","3","конт.","Без распиновки").value)
        assertThrows(IllegalArgumentException::class.java){MiniSharedMaterialParameter("Разъём","3","конт.","")}
    }
    @Test fun invalidGraphicDoesNotBecomeARealCard() {
        val copy=MiniSharedTechBaseMaterial("actros-door-dtc-a16-40f0e3","r1","A16","Scope","Caption",
            listOf("A16","M3","Short"),listOf("Purpose","Location","Signal","Check"),listOf(svg))
        assertEquals(1,copy.svg.size)
        assertThrows(IllegalArgumentException::class.java){copy.copy(version="r2")}
        assertThrows(IllegalArgumentException::class.java){copy.copy(svg=listOf("https://example.test/a.svg"))}
    }
}
