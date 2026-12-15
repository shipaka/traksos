package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniPublicPowerShiftSketchTest {
    @Test fun onlyExactCardAndRevisionCanSelectAnIllustration(){
        val choices=listOf(
            Triple("mercedes-actros-mp4-powershift-a5-tcm","actros-963-715-a5",MiniPublicPowerShiftSketch.A5),
            Triple("mercedes-actros-mp4-powershift-y900-positioner","actros-963-715-y900",MiniPublicPowerShiftSketch.Y900),
            Triple("mercedes-actros-mp4-powershift-b505-oil-temperature","actros-963-715-b505",MiniPublicPowerShiftSketch.B505)
        )
        for((id,sketch,expected) in choices){
            assertEquals(expected,MiniPublicPowerShiftSketch.forExactRelease(id,"r1",sketch))
            assertNull(MiniPublicPowerShiftSketch.forExactRelease(id,"r2",sketch))
            assertNull(MiniPublicPowerShiftSketch.forExactRelease(id,"r1",null))
            assertNull(MiniPublicPowerShiftSketch.forExactRelease(id,"r1","https://invalid.test/image.svg"))
            assertNull(MiniPublicPowerShiftSketch.forExactRelease(id,"r1",listOf(sketch)))
            val unrelated=choices.first{it.first!=id}
            assertNull(MiniPublicPowerShiftSketch.forExactRelease(id,"r1",unrelated.second))
            assertNull(MiniPublicPowerShiftSketch.forExactRelease("isuzu-n-4hk1-nox-v1403","r1",sketch))
        }
    }

    @Test fun openingExactDtoUsesOnlyTheAllowlistedGraphic(){
        val id="mercedes-actros-mp4-powershift-a5-tcm"
        val ref=MiniPublicRef(id,"r1","Actros A5")
        val dto=mapOf("id" to id,"version" to "r1","title" to ref.title,"description" to "TCM",
            "applicability" to "Actros 963, КПП 715","location" to "Слева на позиционере",
            "firstChecks" to "Сверить маркировку","illustrationLabel" to "Физический ориентир",
            "diagram" to listOf("КПП 715","A5 на Y900"))
        val supported=MiniPublicTechBase{dto+("placementSketch" to "actros-963-715-a5")}.open(ref)
        assertEquals(MiniPublicPowerShiftSketch.A5,supported.powerShiftSketch)
        val unsupported=MiniPublicTechBase{dto+("placementSketch" to "actros-963-715-b505")}.open(ref)
        assertNull(unsupported.powerShiftSketch)
        assertEquals(supported.diagram,unsupported.diagram)
    }
}
