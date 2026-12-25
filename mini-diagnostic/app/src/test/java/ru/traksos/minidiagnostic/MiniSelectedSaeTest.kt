package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniSelectedSaeTest {
    private fun v(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private val a=CdpJ1939Route.CAN_6_14_250
    private val b=CdpJ1939Route.CAN_6_14_500
    private val c=CdpJ1939Route.CAN_3_11_250
    @Test fun scaniaCatalogPathIsExperimentalAndRequiresIndividualConfirmation(){
        val g=v("Scania","G",2013)
        assertTrue(MiniOemCoverageIndex.status(g.make,g.model,g.year).usable)
        assertTrue(miniCatalogMakeAvailable(MiniReadBranch.NETWORK,TruckCandidate("Scania",listOf("G"))))
        assertTrue(miniCatalogModelAvailable(MiniReadBranch.NETWORK,"Scania","G"))
        assertTrue(miniCatalogYearAvailable(MiniReadBranch.NETWORK,"Scania","G",2013))
        assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(g.make,g.model,g.year))
        val offer=requireNotNull(MiniSelectedSae.offer(g))
        assertEquals(listOf(a),offer.routes)
        assertTrue(offer.note.contains("5→6"))
        assertTrue(offer.note.contains("FMS"))
        assertFalse(offer.allows(listOf(a),false,false))
        assertFalse(offer.allows(listOf(c),true,false))
        assertFalse(offer.allows(listOf(a,b),true,false))
        assertEquals(listOf(a),offer.toggle(listOf(a),b,true))
        assertTrue(offer.allows(listOf(a),true,false))
        assertEquals(listOf(MiniSelectedSae.event,"SELECTED_SAE_SCANIA_PGR","SELECTED_SAE_LINE_CAN_6_14_250"),offer.events(listOf(a),true,false))
        assertTrue(MiniReadModels.routes(g).isEmpty())
        assertNull(MiniSelectedSae.offer(v("Scania","S",2018)))
        assertNull(MiniSelectedSae.offer(v("Scania","G",2008)))
        assertNull(MiniSelectedSae.offer(v("Scania","R",2017)))
    }
    @Test fun oldVolvoAndNarrowExactOffersKeepTheirOwnNetwork(){
        val fh=v("Volvo","FH",2011)
        assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status("Volvo","FH",2011))
        assertEquals(listOf(a),MiniSelectedSae.offer(fh)?.routes)
        assertEquals(listOf(c),MiniSelectedSae.offer(v("Volvo","VNL",2018))?.routes)
        assertNull(MiniSelectedSae.offer(v("Volvo","FH4",2019)))
        val p=MiniPilotJ1939.profiles.single{it.make=="SITRAK"}
        val offered=requireNotNull(MiniSelectedSae.offer(v(p.make,p.label,p.years.first)))
        assertEquals(listOf(CdpJ1939Route.CAN_11_12_250),offered.routes)
        assertFalse(offered.allows(listOf(a),true,false))
        assertNull(MiniSelectedSae.offer(v(p.make,p.label,p.years.last+1)))
    }
    @Test fun unknownAndGenericAreSeparateAndResultCannotLeakAcrossIdentity(){
        assertNull(MiniSelectedSae.offer(v("Hyundai","HD78",2023)))
        assertNull(MiniSelectedSae.offer(v("Mercedes-Benz","Actros MP3",2013)))
        assertTrue(MiniGenericJ1939.freshRoutes().isEmpty())
        val a=v("Volvo","FH",2011)
        assertTrue(MiniSelectedSae.showResult(a,a," truck ","truck",MiniReadBranch.NETWORK,"j1939pilot",false))
        assertFalse(MiniSelectedSae.showResult(a,a,"truck","truck",MiniReadBranch.NETWORK,"j1939pilot",true))
        assertFalse(MiniSelectedSae.showResult(a,a,"truck","truck",MiniReadBranch.OEM,"scaniaS6",false))
        assertFalse(MiniSelectedSae.showResult(a,v("Volvo","FH",2012),"truck","truck",MiniReadBranch.NETWORK,"j1939pilot",false))
    }
}
