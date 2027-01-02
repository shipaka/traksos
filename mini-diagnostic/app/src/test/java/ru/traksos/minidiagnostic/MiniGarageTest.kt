package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniGarageTest {
    private val isuzu get()=miniDriverIndex.keys.single{it.maker=="Isuzu"}
    private fun truck(model:String,year:Int?,make:String="Исузу")=
        MiniGarageCard("owner",false,MiniGarageVehicle("id",make,model,"",year))

    @Test fun elfAbsIsIndependentOfTheEngineModelYear(){
        val elf=MiniFieldKind.ELF
        val tk4=MiniDriverPlan.tk4()
        val obd=MiniDriverPlan.field(elf)
        for(name in listOf("ELF","N series","elf · N-серия")){
            val card=truck(name,2016)
            assertEquals(elf,miniGarageField(isuzu,card))
            val choices=elf.pickerChoices(isuzu,card)
            assertEquals(listOf(tk4,obd),choices.map{it.second})
            assertTrue(choices.first().first.contains("TK4-24"))
            assertTrue(choices.last().first.contains("OBD"))
            assertEquals(listOf(MiniDriverStep.IsuzuTk4),tk4.steps(true))
            assertEquals(listOf(MiniDriverStep.Engine(MiniObdVehicle.FIELD_AUTO)),obd.steps(true))
        }
        for(year in listOf(2011,2015,2017,2021)){
            val card=truck("ELF",year)
            assertFalse(elf.pickerChoices(isuzu,card).any{it.second.isTk4})
            assertFalse(miniMatches(card,tk4))
        }
        assertTrue(elf.pickerChoices(isuzu,truck("ELF",2011)).any{it.second.truck?.year==2011})
        assertTrue(elf.pickerChoices(isuzu,truck("ELF",2021)).any{it.second.truck?.year==2021})
    }

    @Test fun forwardUsesOnlyTheCompatibleDatedProcedures(){
        val forward=MiniFieldKind.FORWARD
        val hd=MiniDriverPlan.isuzuFNetwork()
        val generic=MiniDriverPlan.field(forward)
        assertNull(MiniScope.from(hd).year)
        for(year in listOf(1998,2001,2016,2021,2022,2023,2024,2026)){
            val card=truck("F series",year)
            val plans=forward.pickerChoices(isuzu,card).map{it.second}
            assertEquals(year in 2022..2023,miniMatches(card,hd))
            assertEquals(year in 2022..2023,hd in plans)
            assertEquals(year==2016,plans.any{it.truck?.year==2016})
            assertEquals(generic,plans.single{it.truck==null && !it.isFNetwork})
            assertTrue(plans.all{it.current() && !it.isTk4})
            if(plans.size>1)assertEquals(forward,miniGarageField(isuzu,card))
        }
        val flow=MiniDriverSearch()
        flow.garage=truck("Forward",2016)
        flow.select(hd)
        assertNull(flow.selected)
        assertFalse(flow.running)
    }

    @Test fun unknownYearPreservesChoicesWithoutAssigningAYear(){
        for(kind in MiniFieldKind.models("Isuzu")){
            val card=truck(kind.model,null)
            val all=kind.choices(miniDriverIndex.getValue(isuzu))
            assertEquals(all,kind.pickerChoices(isuzu,card))
            assertEquals(all,kind.pickerChoices(isuzu,null))
            assertTrue(kind.pickerChoices(isuzu,card.copy(trailer=true)).isEmpty())
            assertTrue(kind.pickerChoices(isuzu,truck(kind.model,null,"Scania")).isEmpty())
        }
        assertNull(miniGarageField(isuzu,truck("N",null)))
    }

    @Test fun aKnownGarageSeriesCannotUseAnotherSeriesProcedure(){
        val forward=truck("Forward",2016)
        val elf=truck("N series",2022)
        assertFalse(miniMatches(forward,MiniDriverPlan.tk4()))
        assertFalse(miniMatches(elf,MiniDriverPlan.isuzuFNetwork()))
        assertTrue(MiniFieldKind.ELF.pickerChoices(isuzu,forward).isEmpty())
        assertTrue(MiniFieldKind.FORWARD.pickerChoices(isuzu,elf).isEmpty())
        assertNull(miniGarageField(isuzu,truck("4HK1",2016)))
    }
}
