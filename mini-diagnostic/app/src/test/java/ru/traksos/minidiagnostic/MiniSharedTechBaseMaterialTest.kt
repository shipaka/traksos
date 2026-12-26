package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSharedTechBaseMaterialTest {
    private val svg="<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 640 330\"><path d=\"M1 1h2\"/></svg>"
    @Test fun yearInputIsOptionalButNeverTruncatedToAnApparentlyValidYear() {
        listOf("","1900","2011","2100").forEach{assertTrue(it,miniFaultYearInputValid(it))}
        listOf(" ","201","20111","1899","2101","2011.0"," 2011","２０１１").forEach{assertFalse(it,miniFaultYearInputValid(it))}
    }
    @Test fun yearScopeRequiresBothBoundsAndSameRequestedYearForExactMatch() {
        val warning=MINI_FAULT_REFERENCE_WARNING+" Original source warning."
        assertTrue(miniFaultYearResponseValid("reference-only",null,null,2011,null,warning))
        assertTrue(miniFaultYearResponseValid("reference-only",2011,2011,2011,null,warning))
        assertTrue(miniFaultYearResponseValid("reference-only",2026,2026,2011,null,warning))
        assertTrue(miniFaultYearResponseValid("reference-only",null,null,2011,2015,warning))
        assertTrue(miniFaultYearResponseValid("exact",2015,2015,2011,2015,"Original source warning."))
        assertFalse(miniFaultYearResponseValid("exact",2011,2011,2011,null,warning))
        assertFalse(miniFaultYearResponseValid("exact",null,null,2011,2015,warning))
        assertFalse(miniFaultYearResponseValid("exact",2016,2016,2011,2015,warning))
        assertFalse(miniFaultYearResponseValid("reference-only",2000,2000,2011,null,warning))
        assertFalse(miniFaultYearResponseValid("reference-only",2011,2012,2011,null,warning))
        assertFalse(miniFaultYearResponseValid("reference-only",null,null,2011,null,"Original source warning only."))
        assertFalse(miniFaultYearResponseValid("reference-only",null,null,2015,2011,warning))
        assertFalse(miniFaultYearResponseValid("something",null,null,null,null,warning))
    }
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
    @Test fun liveNetworkReadConvergesEvenAfterTheReaderWasAlreadyCleared() {
        var validated = true
        var samples = 0
        fun observe():Boolean { samples++;return validated }
        assertEquals(MiniSharedReaderAccess(true,true),miniSharedReadAccess(::observe,true,2000,1000))
        validated = false
        assertEquals(MiniSharedReaderAccess(false,false),miniSharedReadAccess(::observe,true,2000,1001))
        assertEquals(MiniSharedReaderAccess(false,false),miniSharedReadAccess(::observe,true,2000,1002))
        validated = true
        assertEquals(MiniSharedReaderAccess(true,false),miniSharedReadAccess(::observe,true,2000,2000))
        assertEquals(MiniSharedReaderAccess(true,false),miniSharedReadAccess(::observe,false,3000,2001))
        assertEquals(MiniSharedReaderAccess(true,true),miniSharedReadAccess(::observe,true,3000,2001))
        assertEquals(6,samples)
    }

    @Test fun capturedCodeIsASelectorHintNotADecode() {
        assertEquals("40F0E3",MiniSharedTechBaseMaterialRules.capturedCode(" 40F0E3 "))
        assertNull(MiniSharedTechBaseMaterialRules.capturedCode("FAULT"))
        assertNull(MiniSharedTechBaseMaterialRules.capturedCode("SPN 101 FMI 3"))
        assertEquals(3,MiniSharedPowerShiftNode.entries.map{it.materialId}.distinct().size)
        assertEquals("mercedes-actros-mp4-powershift-b505-oil-temperature",MiniSharedPowerShiftNode.B505.materialId)
    }
    @Test fun catalogModelAcceptsServerEquivalentWhitespaceButNotDifferentVehicle() {
        val same=MiniSharedTechBaseMaterialRules::sameCatalogName
        assertTrue(same("Actros MP4","Actros  MP4"))
        assertTrue(same("Actros MP4","\uFEFFACTROS\u00a0\u2007ＭＰ４\u202f"))
        assertTrue(same("Mercedes-Benz","Ｍercedes-Benz"))
        assertFalse(same("Actros MP4","Actros MP5"))
        assertFalse(same("Actros MP4","Actros"))
        assertFalse(same("Actros MP4","Actros-MP4"))
        assertFalse(same("Actros MP4","Actros\u0085MP4"))
        assertFalse(same(" "," "))
    }
    @Test fun mazCanOpenTheServerSelectorButNotByAnUnapprovedAlias() {
        val maz = miniSharedOrientationHint("  мАЗ\u00A0")!!
        assertTrue(maz.contains("5440С5 или 5440С9"))
        assertTrue(maz.contains("Не подменяйте ими 5440В9"))
        assertNull(miniSharedOrientationHint("MAZ"))
        assertNull(miniSharedOrientationHint("КамАЗ"))
        assertNull(miniSharedOrientationHint("МАЗТ"))
        assertFalse(MiniSharedTechBaseMaterialRules.sameCatalogName("5440С5","5440C5"))
        assertTrue(miniSharedOrientationHint("Ford Trucks")!!.contains("F-MAX или F-LINE"))
        assertTrue(miniSharedOrientationHint("Iveco")!!.contains("Stralis"))
        assertTrue(miniSharedOrientationHint("Renault")!!.contains("T High"))
        assertTrue(miniSharedOrientationHint("Volvo")!!.contains("FH4"))
    }

    @Test fun serviceFailuresPromptTheCorrectNextStep() {
        assertTrue(miniSharedFailureText(404).contains("справочнике"))
        assertFalse(miniSharedFailureText(404).contains("подписку"))
        assertTrue(miniSharedFailureText(403).contains("мастера"))
        assertTrue(miniSharedFailureText(409).contains("несколько"))
        assertTrue(miniSharedFailureText(null).contains("подключение"))
    }
    @Test fun parametersRequireConditions() {
        assertEquals("3",MiniSharedMaterialParameter("Разъём","3","конт.","Без распиновки").value)
        assertThrows(IllegalArgumentException::class.java){MiniSharedMaterialParameter("Разъём","3","конт.","")}
    }
    @Test fun largeOrientationListsAreGroupedWithoutChangingSmallLists(){
        assertFalse(miniNeedsOrientationSystemChoice(22,4))
        assertFalse(miniNeedsOrientationSystemChoice(35,1))
        assertTrue(miniNeedsOrientationSystemChoice(35,3))
    }

    @Test fun orientationChoicesRequireExactInternalIdentityAndRevision() {
        val choice=MiniSharedOrientation("iveco-eurocargo-61071","r1","Разъём 61071","Электрика")
        assertEquals("iveco-eurocargo-61071",choice.id)
        assertThrows(IllegalArgumentException::class.java){choice.copy(version="r2")}
        assertThrows(IllegalArgumentException::class.java){choice.copy(id="../workshop")}
        assertThrows(IllegalArgumentException::class.java){choice.copy(system=" ")}
    }

    @Test fun invalidGraphicDoesNotBecomeARealCard() {
        val copy=MiniSharedTechBaseMaterial("actros-door-dtc-a16-40f0e3","r1","A16","Scope","Caption",
            listOf("A16","M3","Short"),listOf("Purpose","Location","Signal","Check"),listOf(svg))
        assertEquals(1,copy.svg.size)
        assertThrows(IllegalArgumentException::class.java){copy.copy(version="r2")}
        assertThrows(IllegalArgumentException::class.java){copy.copy(svg=listOf("https://example.test/a.svg"))}
    }
}
