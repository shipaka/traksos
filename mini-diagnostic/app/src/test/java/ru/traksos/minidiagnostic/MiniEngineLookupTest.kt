package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniEngineLookupTest {
    private fun cards(query:String)=MiniEngineLookup.search(query)
    private fun family(make:String,model:String) =
        MiniEngineLookup.family(MiniEngineLookup.Key(make,model),true)?.second
    private fun plans(make:String,model:String,year:Int) = family(make,model)?.plans?.get(year).orEmpty()

    @Test fun engineSuffixAndSocketOptionMatter() {
        for((model,expected) in listOf("C80N" to "5154","C100T" to "5154","C100N" to "5168",
            "C120T" to "5154","C120S" to "5154","C120N" to "5168","C120L" to "5168")) {
            val variants=plans("Dongfeng",model,2024)
            assertEquals(2,variants.size)
            assertTrue(variants.all{ expected in it.requirement && "15.02.2026" in it.requirement &&
                ", "+model+" по ОТТС" in it.requirement })
            assertTrue(plans("Dongfeng",model,2022).isEmpty())
        }
        assertEquals(4,plans("Dongfeng","C120",2023).size)
        assertTrue(plans("Dongfeng","Z80N",2024).isEmpty())
        assertTrue(cards("ZD30D15").none{it.selectable})
        assertTrue(cards("КрАЗ 258").first().notes.single().engine.contains("238М2"))
        assertFalse(cards("МАЗ 437043").first().selectable)
        assertTrue(cards("МАЗ 437043").first().notes.single().engine.contains("EDC7"))
        assertTrue(plans("МАЗ","6312",2016).all { "6312В9" in it.requirement })
        assertTrue(plans("МАЗ","6312B",2016).isEmpty())
        assertTrue("OM 457LA.V/4" in plans("КамАЗ","65806",2019).single().requirement)
        assertTrue(plans("КамАЗ","65806",2022).isEmpty())
        assertTrue(plans("КамАЗ","65805",2019).isEmpty())
        assertTrue(plans("Sterling","AT9500",2006).single().requirement.contains("160-012"))
        assertTrue(plans("Sterling","LT9500",2006).isEmpty())
        assertTrue(plans("Kenworth","W900B",2013).isEmpty())
        assertEquals(CdpJ1939Route.CAN_6_14_250,plans("Kenworth","W900L",2005).single().diagram?.route)
    }

    @Test fun lookupDoesNotSelectAPlanOrCrossEditorialAliases() {
        val all=MiniEngineDiagram.index
        for((make,groups) in all)for(group in groups) {
            val model=group.group.exactModels.single()
            val key=MiniEngineLookup.Key(make.maker,model)
            assertNull(MiniEngineLookup.family(key,false))
            assertSame(group,MiniEngineLookup.family(key,true)?.second)
            assertTrue(key.title,cards(key.title).any { it.key==key && it.selectable })
        }
        assertNull(family("МАЗ","4371W2"))
        assertNull(family("МАЗ","4371W1 "))
        assertNull(family("МАЗ","5440C9"))
        assertNull(family("SITRAK","C7H MAX"))
        assertNull(family("JAC","N90X"))
        assertNull(family("КамАЗ","Компас 6"))
        assertFalse(cards("5440С9").first().selectable)
        assertTrue(cards("CM2220").map{it.key.make}.toSet().containsAll(setOf("МАЗ","КамАЗ","ГАЗ","JAC","Foton")))
        assertTrue(cards("КамАЗ Компас 9").first().key.model=="Компас 9")
        assertEquals("Zil",cards("ЗИЛ 5301").first().key.make)
        assertEquals("Isuzu",cards("Исузу FSR").first().key.make)
        assertTrue(cards("Mack MD").first().variants.any { "DL10" in it })
        assertTrue(cards("   ").isEmpty())
    }

    @Test fun explicitPartOrFlashNumberOnlyGivesReferenceData() {
        assertTrue(cards("0 281 020 190").isEmpty())
        assertTrue(MiniEngineLookup.reference("0 281 020 190").first().contains("EDC17CV44"))
        val ambiguous=MiniEngineLookup.reference("4921776").joinToString()
        assertTrue("CM2250" in ambiguous && "CM850" in ambiguous)
        assertTrue(MiniEngineLookup.reference("ISUZU  P0087").isEmpty())
        assertTrue(MiniEngineLookup.reference("4hk1 P0087").single().contains("4HK1"))
        assertTrue(MiniEngineLookup.reference("6HK1 P0087").single().contains("6HK1"))
        val faults=MiniEngineLookup.reference("6hk1 Flash 38").joinToString()
        assertTrue("P0079" in faults && "P0080" in faults)
        for(s in listOf("4HK1 FLASH 38","FLASH 38","P0079","6HK1 4HK1 P0087","028102019")) {
            assertTrue(s,MiniEngineLookup.reference(s).isEmpty())
        }
    }

    @Test fun isuzuDoesNotFallBackFromDiagnosticCanToAnyOtherService() {
        val f=plans("Isuzu","Forward",2008)
        assertEquals(2,f.size)
        assertTrue(f.all { it.requirement.contains("FU23") && it.requirement.contains("ISO 15031-5") })
        assertTrue(plans("Isuzu","Forward",2016).isEmpty())
        assertTrue(plans("Isuzu","FSR",2010).isEmpty())
        assertEquals(2,plans("Isuzu","Elf",2008).size)
        for(m in listOf("Elf","Npr","NPS","NMR","NLR")) {
            val list=plans("Isuzu",m,2008)
            assertTrue(list.isNotEmpty())
            assertTrue(list.all{it.requirement.contains("B-79") && it.requirement.contains("B-31") &&
                it.primary.single() is MiniDriverStep.Engine && it.extra.isEmpty()})
        }
        assertTrue(plans("Isuzu","NQR",2008).isEmpty())
        assertTrue(plans("Isuzu","Npr",2020).isEmpty())
    }

    @Test fun chassisAndLineAreRecheckedWhenAFamilySharesAnEngine() {
        fun routes(make:String,model:String,y:Int)=plans(make,model,y).map { requireNotNull(it.diagram).route }
        assertEquals(listOf(CdpJ1939Route.CAN_6_14_500),routes("Mack","MD",2021))
        assertTrue(routes("Mack","MD",2020).isEmpty())
        assertEquals(listOf(CdpJ1939Route.CAN_11_12_250),routes("SITRAK","C7H Nano+TFT",2022))
        assertTrue(routes("SITRAK","C7H Nano+TFT",2023).isEmpty())
        assertEquals(6,plans("Урал","44202 Next",2019).size)
        assertEquals(2,plans("МАЗ","4371W1",2014).size)
        val a=plans("КамАЗ","Компас 9",2023).first()
        val b=plans("КамАЗ","Компас 12",2023).first()
        assertTrue("5154" in a.requirement && "5168" in b.requirement)
        assertFalse(a.copy(truck=b.truck).current())
        assertThrows(IllegalArgumentException::class.java){
            requireNotNull(a.diagram).events(requireNotNull(b.diagram).step)
        }
        assertEquals(2,plans("JAC","N75",2021).size)
        assertTrue(plans("JAC","N75",2020).isEmpty())
        assertTrue(plans("JAC","N90",2025).isEmpty())
        assertEquals(1,plans("КамАЗ","65209",2020).size)
        assertTrue(plans("КамАЗ","65209",2023).isEmpty())
    }
}
