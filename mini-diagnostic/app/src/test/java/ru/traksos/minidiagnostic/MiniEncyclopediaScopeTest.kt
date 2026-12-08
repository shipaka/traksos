package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniEncyclopediaScopeTest {
    private fun family(key:String)=MiniWorkshopFamily(key,key,TruckSystem.ENGINE,emptyList())
    private val volvo=family("bulletin:VOLVO_D16A_EDC_SAMPLE")
    private val man=family("vendor:MAN_KNORR_EBS5")
    private val common=family("vendor:WABCO_MBSP")
    private val shacman=family("bulletin:WEICHAI_EDC17")
    private val trailer=family("trailer:VOLVO_TEST")
    private val sample=listOf(volvo,man,common,shacman,trailer)
    @Test fun namedMakeCandidatesAreNotOtherBrandsOrTrailerRows(){
        assertEquals(setOf(volvo.key),MiniModelWorkshopIndex.brandCandidates("Volvo",sample))
        assertEquals(setOf(man.key),MiniModelWorkshopIndex.brandCandidates("MAN",sample))
        assertEquals(setOf(shacman.key),MiniModelWorkshopIndex.brandCandidates("Shacman",sample))
        assertTrue(MiniModelWorkshopIndex.brandCandidates("Unknown",sample).isEmpty())
    }
    @Test fun vehicleScopeIncludesExactLinksAndCandidatesButNotUnrelated(){
        val linked=setOf(common.key)
        val candidates=setOf(volvo.key)
        assertTrue(MiniModelWorkshopIndex.inVehicleScope(volvo,linked,candidates,false))
        assertTrue(MiniModelWorkshopIndex.inVehicleScope(common,linked,candidates,false))
        assertFalse(MiniModelWorkshopIndex.inVehicleScope(man,linked,candidates,false))
        assertTrue(MiniModelWorkshopIndex.inVehicleScope(man,linked,candidates,true))
    }
    @Test fun missingModelEvidenceDoesNotTurnIntoGenericFitment(){
        assertTrue(sample.none{MiniModelWorkshopIndex.inVehicleScope(it,emptySet(),emptySet(),false)})
        assertTrue(sample.all{MiniModelWorkshopIndex.inVehicleScope(it,emptySet(),emptySet(),true)})
    }
}
