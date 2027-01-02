package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRoutePickerTest {
    @Test fun availableFilterAndYearMarkersAgreeWithTheActionsForEachRole(){
        val full=miniRouteModels("",onlyReady=false,master=true)
        assertEquals(full,miniRouteModels("",onlyReady=false,master=false))
        val automatic=miniRouteModels("",onlyReady=true,master=false)
        val manual=miniRouteModels("",onlyReady=true,master=true)
        assertTrue(automatic.isNotEmpty())
        assertEquals(full.filter{it.automatic},automatic)
        assertEquals(full.filter{it.active.isNotEmpty()},manual)
        for(model in full){
            for(master in listOf(false,true)){
                assertEquals(model.canChooseRoute(master),model.editions.any{it.canChooseRoute(master)})
                for(edition in model.editions){
                    val options=edition.visiblePlans(master)
                    assertEquals(edition.canChooseRoute(master),options.isNotEmpty() || master && edition.volvo!=null)
                    if(!master)assertEquals(edition.plans.filterNot{it.requiresMaster},options)
                }
            }
        }
    }

    @Test fun roleChangeHidesManualYearsAndDoesNotTrapBackInTheCableGuide(){
        val scan=MiniRouteCatalog.models.single{it.make=="Scania" && it.model=="G"}
        val diagram=scan.editions.single{it.year==2011}.plans.single{it.diagram?.scope=="SCANIA_PGR"}
        val manual=MiniRouteCatalog.Edition(2011,listOf(diagram),null)
        assertTrue(manual.canChooseRoute(true))
        assertFalse(manual.canChooseRoute(false))
        assertTrue(manual.visiblePlans(false).isEmpty())
        assertEquals(listOf(diagram),manual.visiblePlans(true))
        val state=MiniRouteBrowser().apply{selected=scan;year=2011;cables=true}
        assertTrue(state.back(master=true))
        assertSame(scan,state.selected)
        state.cables=true
        assertTrue(state.back(master=false))
        assertNull(state.selected)
        assertNull(state.year)
        assertFalse(state.cables)
        assertFalse(state.back(master=false))
    }

    @Test fun actrosVariantBackReturnsToTheOriginalModelAndYear(){
        val models=MiniRouteCatalog.models.filter{it.make=="Mercedes-Benz"}
        val origin=models.single{it.model=="Actros 3"}
        val variant=models.single{it.model=="Actros MP3"}
        val state=MiniRouteBrowser().apply{selected=origin;year=2012;query="Actros"}
        state.openRelated(variant,master=false)
        assertSame(variant,state.selected)
        state.year=2013
        assertTrue(state.back(master=false))
        assertSame(origin,state.selected)
        assertEquals(2012,state.year)
        assertTrue(state.back(master=false))
        assertNull(state.selected)
        assertNull(state.year)
        assertEquals("Actros",state.query)
    }
}
