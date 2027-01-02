package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniScaniaApplicationsTest {
    private val windows=mapOf(
        2009..2012 to listOf("P230","P270","R380","R470","G420","P420","R420","R500"),
        2009..2016 to listOf("P310"),
        2012..2016 to listOf("G400","R400","G400B","P360B","P440"),
        2013..2014 to listOf("P400"),
        2013..2013 to listOf("P480","G400LB6X2"),
        2009..2009 to listOf("R380LB"),
        2011..2012 to listOf("R500L"),
        2010..2010 to listOf("P380","R230","R270","R310","R620","R620A")
    )

    @Test fun onlyExactS6ApplicationsUseTheDocumentedYears(){
        for((years,models) in windows)for(model in models)for(year in 2008..2017){
            val message="Scania $model $year"
            assertEquals(message,year in years,ScaniaS6.documentedModel(model,year))
            assertEquals(message,year in years,ScaniaS6.supports("Scania",model,year))
            assertEquals(message,year in years,ScaniaS6.equipment(model,year).contains("EMS S6"))
            assertFalse(ScaniaS6.supports("Volvo",model,year))
            assertFalse(ScaniaS6.documentedModel("$model Euro 6 до 2017",year))
        }
        for(model in listOf("P400","G400B-2","R400E","R620A","R380LB","R500LB","G420 Super 2022–2024")){
            assertFalse(model,ScaniaS6.supports("Scania",model,2012))
            assertEquals("",ScaniaS6.equipment(model,2012))
        }
        assertTrue(ScaniaS6.equipment("R400",2014).contains("DC13 113 PDE"))
        assertTrue(ScaniaS6.equipment("R620",2010).contains("DC16 08"))
        assertEquals("",ScaniaS6.equipment("R500",2022))
    }

    @Test fun exactBadgeSelectionKeepsTheFactoryPassAndOriginalVehicle(){
        val families=miniDriverIndex.entries.single{it.key.maker=="Scania"}.value
        for((years,models) in windows)for(model in models){
            val row=MiniDriverRanges.visible(families,model).single{it.series.title==model}
            assertEquals(model,years,row.years)
            val plan=row.plans.single()
            val v=requireNotNull(plan.truck)
            assertEquals(model,v.model)
            assertTrue(plan.permitted(false))
            assertEquals(listOf(MiniDriverStep.Scania),plan.primary)
            assertTrue(plan.extra.isEmpty())
            assertEquals(ScaniaS6.Pass.TRUCK,plan.scaniaPass)
            assertEquals(ScaniaS6.trucks(),plan.blocks().map{it.scaniaAddress})
            assertTrue("SCANIA_ROUTES_26" in v.scaniaJournalEvents(null,plan.scaniaPass))
            assertNull(MiniSelectedSae.offer(v))
        }
    }

    @Test fun ecuIdentificationPrecedesTheListAndBusOnlyAddressesStayOut(){
        val routes=MiniReadCommands.routes(MiniDriverStep.Scania)
        val ids=ScaniaS6.targets(null,ScaniaS6.Pass.TRUCK)
        assertEquals(26,ids.size)
        assertFalse("21" in ids)
        assertEquals(ids.size,routes.size)
        for((id,route) in ids.zip(routes)){
            assertEquals(listOf("*66A_1_250_18DA${id}FA_18DAFA${id}_000_0","*608_1A_80","*608_17_FF_FF"),
                route.commands)
        }
    }
}
