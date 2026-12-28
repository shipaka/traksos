package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniChannelEvidenceTest {
    @Test fun correlateAndroidAndMatrix(){
        val g=MiniChannelEvidence.g2011
        assertEquals(27,g.distinctBy{it.opening}.size)
        assertEquals(8,g.count{it.records!=null})
        assertEquals(39,g.sumOf{it.records ?: 0})
        assertEquals(1,g.count{it.records==0})
        val absent=g.filter{it.response.takeLast(2) !in MiniAutocomMatrix.scania.keys}
        assertEquals(24,g.size-absent.size)
        val extended=MiniAutocomMatrix.rows.filter{it.make=="Scania" && it.family=="6A" &&
            it.sim=="1" && it.speed==250 && it.state=="extended"}.map{it.id}.toSet()
        assertEquals(listOf("18DAFA1E"),absent.map{it.response}.filter{it in extended})
        assertEquals(setOf("18DAFA00","18DAFA0B"),absent.map{it.response}.toSet()-extended)
        assertEquals(32,MiniAutocomMatrix.shared.size)
        assertEquals(9,MiniChannelEvidence.field(CdpBtBenchProfile.SCANIA_G_ENGINE)?.records ?: -1)
        assertNull(MiniChannelEvidence.field(CdpBtBenchProfile.SCANIA_S_ENGINE_18))
        assertEquals(setOf("Volvo","Renault Trucks"),MiniChannelEvidence.matches(CdpBtBenchProfile.VOLVO_FH4_EBS).map{it.make}.toSet())
    }
    @Test fun oneRouteDoesNotImplyConfirmation(){
        val a=CdpJ1939Route.CAN_6_14_250
        val b=CdpJ1939Route.CAN_6_14_500
        val offer=MiniSelectedSae.Offer(listOf(a),"","TEST")
        assertEquals(listOf(a),offer.automaticRoutes())
        assertFalse(offer.allows(offer.automaticRoutes(),false,false))
        assertTrue(offer.copy(routes=listOf(a,b)).automaticRoutes().isEmpty())
    }
    @Test fun pairIsExplicitAndStopsOnFailure(){
        val engine=CdpBtBenchProfile.VOLVO_FH4_ENGINE
        val ebs=CdpBtBenchProfile.VOLVO_FH4_EBS
        assertTrue(CdpFieldRead.valid(engine,CdpFieldRead.events(engine,true)))
        assertFalse(CdpFieldRead.valid(ebs,CdpFieldRead.events(engine,true)))
        val sent=mutableListOf<CdpBtBenchProfile>()
        CdpFieldRead.pair{sent.add(it);MiniBenchResult(MiniBenchOutcome.FAILED,"")}
        assertEquals(listOf(engine),sent)
        sent.clear()
        var partial=""
        val r=CdpFieldRead.pair({partial=it}){sent.add(it);MiniBenchResult(MiniBenchOutcome.SPP_NO_ECU_DATA,it.name)}
        assertTrue(partial.contains(engine.name))
        assertEquals(listOf(engine,ebs),sent)
        assertEquals(MiniBenchOutcome.SPP_NO_ECU_DATA,r.outcome)
        assertTrue(r.message.contains(engine.name) && r.message.contains(ebs.name))
    }
    @Test fun guidedPickerReachesFieldProfilesWithoutEnablingAdjacentYears(){
        val oem=MiniReadBranch.OEM
        for((make,model,year) in listOf(Triple("Scania","S",2018),Triple("Volvo","FH4",2019),
            Triple("Isuzu","F series",2016),Triple("Isuzu","N series",2011))){
            val maker=TruckCatalog.candidates.single{it.maker==make}
            assertTrue(model in maker.families)
            assertTrue(miniCatalogMakeAvailable(oem,maker))
            assertTrue(miniCatalogModelAvailable(oem,make,model))
            assertTrue(miniCatalogYearAvailable(oem,make,model,year))
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,maker,model,year,null))
            assertTrue(miniGuidedReadAllowed(oem,v))
            assertFalse(miniCatalogYearAvailable(oem,make,model,year-1))
        }
        assertFalse(miniCatalogYearAvailable(oem,"Volvo","FM12",2003))
    }
}
