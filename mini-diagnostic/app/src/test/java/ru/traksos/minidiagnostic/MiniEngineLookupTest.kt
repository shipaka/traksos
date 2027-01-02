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
        val z80=plans("Dongfeng","Z80N",2024).single()
        assertTrue(z80.requiresMaster && z80.engineDiagram!=null && "ZD30D15-5N" in z80.requirement)
        assertFalse(z80.permitted(false))
        assertTrue(plans("Dongfeng","Z80N",2022).isEmpty())
        assertTrue(cards("ZD30D15").any{it.selectable && it.key.model=="Z80N"})
        assertTrue(cards("КрАЗ 258").first().notes.single().engine.contains("238М2"))
        assertTrue(cards("МАЗ 437043").first().selectable)
        assertTrue(plans("МАЗ","437043",2008).isEmpty())
        assertTrue(plans("МАЗ","437043",2010).all{it.requiresMaster && "EDC7" in it.requirement})
        assertTrue(cards("МАЗ 437043").first().notes.single().engine.contains("EDC7"))
        assertTrue(plans("МАЗ","6312",2016).all { "6312В9" in it.requirement })
        val versions=plans("МАЗ","6312B",2016)
        assertEquals(4,versions.size)
        assertEquals(2,versions.count{"6312В9" in it.requirement})
        assertEquals(2,versions.count{"6312В7" in it.requirement})
        assertTrue(plans("МАЗ","6312B",2018).isEmpty())
        assertTrue("OM 457LA.V/4" in plans("КамАЗ","65806",2019).single().requirement)
        assertTrue(plans("КамАЗ","65806",2022).isEmpty())
        assertTrue(plans("КамАЗ","65805",2019).isEmpty())
        assertTrue(plans("Sterling","AT9500",2006).single().requirement.contains("160-012"))
        assertTrue(plans("Sterling","LT9500",2002).isEmpty())
        val lt=plans("Sterling","LT9500",2006).single()
        assertEquals("TYPE1_LT9500",lt.diagram?.scope)
        assertFalse("160-012" in lt.requirement)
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
        assertNotNull(family("МАЗ","4371W2"))
        assertNull(family("МАЗ","4371W2 "))
        assertNull(family("МАЗ","4371W1 "))
        assertNull(family("МАЗ","5440C9"))
        assertNull(family("SITRAK","C7H MAX"))
        assertTrue(plans("JAC","N90X",2025).isEmpty())
        assertTrue("B4.5EV160" in plans("JAC","N90X",2026).single().requirement)
        assertTrue(plans("КамАЗ","Компас 6",2023).isEmpty())
        assertTrue("43086" in plans("КамАЗ","Компас 6",2024).single().requirement)
        assertTrue(cards("5440С9").first().selectable)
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

    @Test fun lampCodesBelongOnlyToTheExactMazTable() {
        assertEquals(110,MiniMaz4371Codes.subjects.size)
        fun text(input:String)=MiniEngineLookup.reference(input).joinToString(" ")
        assertTrue("J1939" in text("МАЗ 4371W2 4-2-6"))
        assertTrue("J1587" in text("maz-4371w1 flash 414"))
        assertTrue("ISF3.8" in text("4371W1 441"))
        assertTrue("4ISBe4" in text("МАЗ-4371W2 код 441"))
        for(code in MiniMaz4371Codes.subjects.keys){
            val a=text("4371W1 $code")
            assertEquals(a,text("4371W1 "+code.toString().toList().joinToString("-")))
            assertTrue("лампа $code" in a)
            assertEquals(code in setOf(312,314,323,325),"неприменима" in a)
        }
        assertTrue("№ 2" in text("4371W2 315"))
        assertTrue("нет" in text("4371W1 999"))
        for(q in listOf("441","МАЗ 4371 441","4371W3 441","4371W2 SPN 441","4371W2 P0441","4371W2 4--41"))
            assertTrue(q,MiniEngineLookup.reference(q).isEmpty())
    }

    @Test fun commandsOnlyFilterCanonicalPlansAndCannotSwitchNetworks() {
        val w=MiniEngineLookup.Key("МАЗ","4371W2")
        val cmd="*65B_6E_250"
        assertTrue(cards(cmd).any{it.key==w})
        assertNull(MiniEngineLookup.family(w,false,cmd))
        assertNull(MiniEngineLookup.family(w,true,"*608 01 03"))
        assertNull(MiniEngineLookup.family(w,true,"*65B_6E_25"))
        assertTrue(cards("*65B_6E_250 EXTRA").isEmpty())
        assertTrue(cards("*608 01 04").isEmpty())
        for(command in listOf(cmd,"*65B_6E_500","*608V00_FE_CA","*608V00_FE_CB","*650","*652_9_8","*608 01 03","*608 01 07")){
            val found=cards(command)
            assertTrue(command,found.isNotEmpty())
            for(card in found){
                val filtered=requireNotNull(MiniEngineLookup.family(card.key,true,command)).second
                val source=requireNotNull(family(card.key.make,card.key.model))
                for((year,plans) in filtered.plans)for(p in plans){
                    assertTrue(source.plans.getValue(year).any{it===p})
                    assertTrue(command in MiniReadCommands.routes(p.primary.single()).single().commands)
                    assertFalse(p.permitted(false))
                }
            }
        }
        val only=requireNotNull(MiniEngineLookup.family(w,true,cmd)).second
        assertEquals(setOf(2013,2014,2015),only.plans.keys)
        assertTrue(only.plans.values.all{it.single().diagram?.route==CdpJ1939Route.CAN_6_14_250})
        assertEquals(2,plans("МАЗ","4371W2",2014).size)
        assertTrue(plans("МАЗ","4371W2",2016).isEmpty())
        assertTrue(plans("МАЗ","4371W2",2014).all{"4ISBe4185" in it.requirement})
        assertTrue(plans("Isuzu","N75.190",2024).all{"4HK1E6-E" in it.requirement})
        assertTrue(plans("Isuzu","N75.190",2023).isEmpty())
        assertEquals(2,plans("Isuzu","N55.150N",2026).size)
        assertTrue(plans("Isuzu","N35.120",2026).isEmpty())
    }
}
