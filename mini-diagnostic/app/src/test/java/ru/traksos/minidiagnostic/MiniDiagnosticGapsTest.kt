package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDiagnosticGapsTest {
    private fun inspect(make:String,model:String,year:Int)=
        requireNotNull(MiniDiagnosticGaps.inspect(make,model,year))
    @Test fun lookupMatchesActualPickerAndOnlyItsYears(){
        val keys=MiniTruckPicker.candidates.flatMap{m->m.families.map{m.maker to it}}
        assertEquals(keys,MiniDiagnosticGaps.trucks.map{it.make to it.model})
        assertEquals(keys.size,keys.distinct().size)
        val all=MiniDiagnosticGaps.search("",false)
        assertEquals(all.size,all.map{it.title}.distinct().size)
        for(key in MiniDiagnosticGaps.trucks){
            val year=requireNotNull(key.years.firstOrNull()){key.title}
            val summary=inspect(key.make,key.model,year)
            assertTrue(summary.step.detail.isNotBlank())
        }
        assertNull(MiniDiagnosticGaps.inspect("Volvo","B10M",2011))
        assertNull(MiniDiagnosticGaps.inspect("Scania","G Euro 6 2024+",2011))
        assertNull(MiniDiagnosticGaps.inspect("Scania","G",2099))
    }
    @Test fun referencesDoNotExpandEligibility(){
        val all=MiniDiagnosticGaps.search("",true)
        val pairs=all.map{it.make to it.model}.toSet()
        for(ref in MiniDiagnosticSources.refs){
            assertTrue(ref.url.startsWith("https://"))
            for(model in ref.models)assertTrue(ref.make+" "+model,ref.make to model in pairs)
        }
        assertTrue(MiniDiagnosticSources.forYear("MAN","TGS",2014).none{it.kind==MiniDiagnosticSources.Kind.UNITS})
        assertTrue(MiniDiagnosticSources.forYear("MAN","TGS",2013).any{it.kind==MiniDiagnosticSources.Kind.UNITS})
        assertTrue(MiniDiagnosticSources.entries("Scania","R124").isEmpty())
        assertTrue(MiniDiagnosticSources.entries("Isuzu","N series").none{it.fact.contains("GMLAN")})
        assertTrue(MiniDiagnosticGaps.search("M72 HD78",true).any{it.make=="Hyundai"})
        assertEquals(MiniDiagnosticGaps.Step.PORT,inspect("Hyundai","HD78",2013).step)
        assertNull(inspect("Hyundai","HD78",2013).network)
        assertFalse(inspect("Isuzu","N series",2008).refs.any{it.fact.contains("J105/20")})
        assertTrue(inspect("Isuzu","N series",2008).refs.any{it.fact.contains("J-14/58")})
    }
    @Test fun separateOemLinkTrialAndNetwork(){
        val mp3=inspect("Mercedes-Benz","Actros MP3",2013)
        assertEquals(MiniDiagnosticGaps.Step.LIST,mp3.step)
        assertTrue(mp3.blocks.any{it.startsWith("Ошибки · MR")})
        assertTrue(mp3.blocks.any{it.startsWith("Связь · FM")})
        assertEquals(MiniDiagnosticGaps.Step.LINK,inspect("Volvo","FH4",2019).step)
        assertEquals(MiniDiagnosticGaps.Step.BUS,inspect("Shacman","X6000",2023).step)
        assertNotNull(inspect("Shacman","X6000",2023).network)
        assertTrue(MiniDiagnosticGaps.search("B337",true).none{it.model=="EB+ 4.0"})
        assertTrue(MiniDiagnosticGaps.search("TEBS G2",true).any{it.make=="Knorr-Bremse"})
    }
    @Test fun onlyExactFieldKeyHasHistory(){
        val g=inspect("Scania","G",2011)
        assertEquals(MiniDiagnosticGaps.Step.FIELD,g.step)
        val history=requireNotNull(g.field)
        assertTrue(history.contains("списков: 8, из них пустых: 1, кодов: 39, без ответа ЭБУ: 19"))
        assertNull(inspect("Scania","P",2011).field)
        assertNull(inspect("Scania","G",2012).field)
        assertNull(inspect("Scania","G Series",2011).field)
    }
}
