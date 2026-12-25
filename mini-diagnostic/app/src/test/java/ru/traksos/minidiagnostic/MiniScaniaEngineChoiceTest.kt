package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniScaniaEngineChoiceTest {
    private fun truck(make:String="Scania",model:String="G",year:Int=2011)=
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null)!!
    private val engine=MiniScanBlock("S6_00","Двигатель EMS S6",listOf("EMS 8704"),true)
    private val acc=MiniScanBlock("S6_19","Климат ACC",listOf("ACC 5"),true)
    @Test fun onlyRespondingEngineInSupportedScaniaScope(){
        assertNotNull(MiniScaniaEngineChoice.context(truck(),"",engine,1))
        listOf(acc,engine.copy(responded=false),engine.copy(refused=true),engine.copy(linkOnly=true),null).forEach{
            assertNull(MiniScaniaEngineChoice.context(truck(),"",it,1))
        }
        assertNull(MiniScaniaEngineChoice.context(truck("Volvo","FH"),"",engine,1))
        assertNull(MiniScaniaEngineChoice.context(truck(year=2024),"",engine,1))
    }
    @Test fun selectionIsOptionalAndExplicit(){
        val c=MiniScaniaEngineChoice.context(truck(),"",engine,1)!!
        assertEquals(MiniScaniaEngineVariant.AUTO,MiniScaniaEngineChoice.selected(c,null))
        assertEquals(listOf("Авто / неизвестен","DC1224 · HPI","DC13103 · PDE","Другой двигатель"),MiniScaniaEngineChoice.options.map{it.title})
        for(v in MiniScaniaEngineChoice.options)assertEquals(v,MiniScaniaEngineChoice.selected(c,MiniScaniaEngineAnnotation(c,v)))
    }
    @Test fun vehicleYearAliasAndSessionChangeReset(){
        val c=MiniScaniaEngineChoice.context(truck(),"",engine,1)!!
        val a=MiniScaniaEngineAnnotation(c,MiniScaniaEngineVariant.DC13103_PDE)
        listOf(c.copy(vehicle=truck(model="R")),c.copy(vehicle=truck(year=2012)),c.copy(alias="other"),c.copy(sessionEpoch=2)).forEach{
            assertEquals(MiniScaniaEngineVariant.AUTO,MiniScaniaEngineChoice.selected(it,a))
        }
    }
    @Test fun annotationNeverMutatesRawCodeOrSelectedRoute(){
        val v=truck(); val c=MiniScaniaEngineChoice.context(v,"",engine,1)!!
        val before=v.journalEvents(); val row=engine.copy()
        MiniScaniaEngineChoice.options.forEach{MiniScaniaEngineChoice.selected(c,MiniScaniaEngineAnnotation(c,it))}
        assertEquals(before,v.journalEvents()); assertEquals(row,engine)
        assertTrue(MiniScaniaRead.supported(v)); assertEquals(listOf("EMS 8704"),engine.codes)
    }
}
