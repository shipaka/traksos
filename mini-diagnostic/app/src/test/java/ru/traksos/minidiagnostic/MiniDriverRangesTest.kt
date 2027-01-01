package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDriverRangesTest {
    private fun groups(make:String)=miniDriverIndex.entries.single{it.key.maker==make}.value

    @Test fun everyExecutableTruckYearCanBeFoundInTheFullCatalog(){
        var checked=0
        for(model in MiniRouteCatalog.models)for(edition in model.editions){
            val v=model.selection(edition.year) ?: continue
            checked++
            val plan=MiniDriverPlan.forTruck(v) ?: continue
            if(!plan.requiresMaster)assertTrue(v.label,plan in edition.plans)
        }
        println("DRIVER_RESOLVED checked=$checked")
    }

    @Test fun onlyEquivalentConsecutiveYearsFoldAndEveryOriginalPlanSurvives(){
        var years=0
        var rows=0
        var choices=0
        var exact=0
        val unique=mutableSetOf<MiniDriverRanges.Path>()
        for((make,families) in miniDriverIndex)for(family in families){
            assertEquals(family.plans.keys.sorted(),family.ranges.flatMap{it.years}.sorted())
            years+=family.plans.size
            rows+=family.ranges.size
            exact+=family.exact.values.sumOf{it.size}
            for(row in family.ranges){
                val paths=row.plans.map(MiniDriverRanges::path).toSet()
                for(y in row.years)assertEquals(row.label,paths,MiniDriverRanges.options(family.plans.getValue(y)).map(MiniDriverRanges::path).toSet())
                for(p in row.plans){
                    val v=requireNotNull(p.truck)
                    assertTrue(p.title,p.permitted(false))
                    assertEquals(make.maker,v.make)
                    assertEquals(MiniConnectionYears.label(row.years),v.yearLabel)
                    if(row.years.first!=row.years.last){
                        assertNull(MiniScope.from(p).year)
                        assertTrue(p.title,v.yearLabel in MiniScope.from(p).profile)
                        assertFalse(v.journalEvents().any{it.startsWith("SEL_YEAR_")})
                    }
                    p.steps(true).filterIsInstance<MiniDriverStep.Network>().forEach{
                        assertTrue(MiniFieldNetwork.events(p,it).isNotEmpty())
                    }
                    unique+=MiniDriverRanges.path(p)
                }
                if(row.plans.size>1)choices++
            }
        }
        assertTrue(rows<years)
        println("DRIVER_WINDOWS years=$years rows=$rows variants=$choices exact=$exact unique=${unique.size}")
    }

    @Test fun scaniaRetainsTheWideSeriesAndExactSearchKeysWithoutSavingAnInventedYear(){
        val families=groups("Scania")
        val row=MiniDriverRanges.visible(families,"G-серия").single{it.series.id=="SCG"}
        assertEquals("G-серия · 2009–2016",row.label)
        val p=row.plans.single()
        assertEquals("Scania · G · 2009–2016",p.title)
        assertTrue(p.current() && requireNotNull(p.scaniaSeven()).current())
        assertTrue(p.blocks().all{requireNotNull(p.onlyBlock(it)).current()})
        val v=requireNotNull(p.truck)
        assertNull(v.exactYear)
        assertNull(MiniDriverPlan.forTruck(v.inSpan(2008..2016)))
        assertNull(MiniDriverPlan.forTruck(v.inSpan(2012..2016)))
        assertFalse(p.copy(extra=listOf(MiniDriverStep.Scania)).current())
        val tags=v.scaniaJournalEvents(null,p.scaniaPass)
        val lines=listOf("START UTC_EPOCH_MS=42 MODE=scaniaS6")+tags.map{"1 EVENT "+it}
        val selection=requireNotNull(MiniSelectedJournalContext.selected(lines))
        assertEquals(p.title,selection.label)
        assertNull(selection.year)
        assertEquals(2009..2016,selection.span)
        assertNull(MiniSelectedJournalContext.selected(lines.map{it.replace("SEL_RANGE_2009_2016","SEL_RANGE_2017_2016")}))
        assertNull(MiniSelectedJournalContext.selected(lines.map{it.replace("SCANIA_RANGE_2009_2016_","SCANIA_2016_")}))
        val exact=MiniRouteCatalog.models.single{it.make=="Scania" && it.model=="R440"}
        assertTrue(exact.active.any{it.year==2012 && it.automatic})
        assertFalse(exact.active.any{it.year==2011 && it.automatic})
        val badge=MiniDriverRanges.visible(families,"R440").single()
        assertEquals(2012..2016,badge.years)
        assertTrue(badge.plans.single().current())
        assertEquals("R440",badge.plans.single().truck?.model)
        val old=groups("Scania").single{it.group.id=="SCG"}.plans.getValue(2011).single()
        assertEquals(2011,MiniScope.from(old).year)
        assertNotEquals(miniShortKey(old),miniShortKey(p))
        assertTrue("SEL_YEAR_2011" in requireNotNull(old.truck).scaniaJournalEvents(null,old.scaniaPass))
    }

    @Test fun aliasesAndRatingsDoNotAskTheDriverToChooseAnIdenticalConnection(){
        for((make,name) in listOf("Renault Trucks" to "Magnum","Renault Trucks" to "Premium","Volvo" to "FH12")){
            val row=groups(make).single{it.group.title==name}.ranges.single{2011 in it.years}
            val p=row.plans.single()
            assertTrue(p.current())
            assertEquals(name,p.modelLabel)
            assertEquals("EOBD_VARIANT",(p.primary.single() as MiniDriverStep.Network).scope)
            assertTrue(p.requirement.contains("6/14"))
        }
        val row=groups("КамАЗ").single{it.group.title=="65115"}.ranges.single{2010 in it.years}
        val common=row.plans.single{it.truck?.model?.contains("Cummins")==true}
        assertTrue(common.current())
        assertTrue("6ISBe 285" in common.requirement && "6ISBe 300" in common.requirement)
        assertTrue("285" !in MiniDriverRanges.choiceLabel(common))
        assertTrue(MiniFieldNetwork.events(common,common.primary.single() as MiniDriverStep.Network)
            .contains("SELECTED_SAE_KAMAZ_CM2150C_TYPE1"))
        assertTrue(groups("MAN").single{it.group.title=="TGX"}.ranges.single{2012 in it.years}.plans.size>1)
    }

    @Test fun optionChangesAndGapsSplitEvenWhereTheBasicReaderIsIdentical(){
        val group=groups("Scania").single{it.group.id=="SCG"}
        val plans=group.plans.filterKeys{it!=2013}.mapValues{(year,p)->
            if(year==2011)p+listOf(p.single().copy(requirement="Другая колодка")) else p}
        val rows=MiniDriverRanges.rows(group.copy(plans=plans))
        assertEquals(listOf(2014..2016,2012..2012,2011..2011,2009..2010),rows.map{it.years})
        assertEquals(2,rows.single{2011 in it.years}.plans.size)
    }
}
