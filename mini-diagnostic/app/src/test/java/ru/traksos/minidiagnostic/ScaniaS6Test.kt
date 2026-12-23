package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class ScaniaS6Test {
    @Test fun originalManufacturerRecords(){
        val raw="*87 2 16 10 231 1 32 9 10 12 88 41 16 12 231 1 32 9 10 12 88 41"
        assertEquals(listOf("Код 4106\nЗапись HEX 10 0A E7 01 20 09 0A 0C 58 29",
            "Код 4108\nЗапись HEX 10 0C E7 01 20 09 0A 0C 58 29"),MiniScaniaRead.records(raw))
        assertNull(MiniScaniaRead.records(raw.dropLast(3)))
        assertTrue(MiniScaniaRead.records("*87 0")!!.isEmpty())
    }
    @Test fun familyBoundaries(){
        assertTrue(ScaniaS6.supports("Scania","P",2009))
        assertTrue(ScaniaS6.supports("Scania","R440 Euro 6 до 2017",2014))
        assertFalse(ScaniaS6.supports("Scania","R440 Euro 6 до 2017",2010))
        assertFalse(ScaniaS6.supports("Scania","G",2017))
        assertFalse(ScaniaS6.supports("Scania","R Super Euro 6 2024+",2014))
        assertFalse(ScaniaS6.supports("MAN","G",2011))
    }

    @Test fun catalogAliasesUseTheExistingRoutesAndKeepTheSelectedName(){
        val brand=TruckCatalog.candidates.single{it.maker=="Scania"}
        for(model in listOf("PGR","G Series","R Series","P.g.r-Serien","P450","R440","R450","G450")){
            val v=checkNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,brand,model,2014,null))
            assertTrue(model,MiniScaniaRead.supported(v))
            assertEquals(model,v.model)
            assertFalse(ScaniaS6.supports("Scania",model,2017))
            assertFalse(ScaniaS6.supports("MAN",model,2014))
        }
        val early=brand.families.filter{it.matches(Regex("[GPR][0-9]{3} Euro 6 до 2017"))}
        assertEquals(28,early.size)
        for(full in early){
            val short=full.substringBefore(' ')
            assertTrue(short in brand.families)
            for(year in 2012..2016)assertTrue(ScaniaS6.supports("Scania",short,year))
            if(short!="G250")assertFalse(ScaniaS6.supports("Scania",short,2011))
        }
        for(model in listOf("R113","P112","S450","R770","R770 Euro 6 до 2017",
            "R450 Euro 6 2017–2024","G450 Super 2022–2024","R440 ","NTG")){
            assertFalse(ScaniaS6.supports("Scania",model,2014))
        }
    }

    @Test fun journalSeparatesOutcomes(){
        assertEquals("S6_00_ID_UNCONFIRMED",ScaniaS6.outcome("00",null,false))
        assertEquals("S6_00_DTC_UNREAD",ScaniaS6.outcome("00",null,true))
        assertEquals("S6_00_ZERO_DTC",ScaniaS6.outcome("00",emptyList(),true))
        assertEquals("S6_00_DTC_COUNT_1",ScaniaS6.outcome("00",listOf("Код 576"),true))
    }

    @Test fun listAndNoReplyAreDistinct(){
        assertEquals(emptyList<String>(),ScaniaS6.decode("*87 0"))
        assertEquals(listOf("Код 4106","Код 4108"),ScaniaS6.decode(
            "*87 2 16 10 231 1 32 9 10 12 88 41 16 12 231 1 32 9 10 12 88 41"))
        for(bad in listOf("*!","*87 0 1","*87 1","*87 -1","*87 256","*87 1 16 10"))
            assertNull(ScaniaS6.decode(bad))
    }

    @Test fun alternativeEngineAndMissingIdentityDoNotBlockOtherRoutes(){
        for(engine in listOf("*90 128 65 66 67 68","*!","*90 128 0 0 0 0")){
            val rows=mutableListOf<String>()
            var address=""
            var closes=0
            val readable=engine.endsWith("67 68")
            ScaniaS6.scan({ command->
                when(command){
                    "*203" -> if(address.isEmpty()) "*0 2498" else "*1 2498"
                    "*20A" -> "*CDP+"
                    "*200" -> "*987654"
                    "*201" -> "*3201"
                    "*60b" -> "*128"
                    "*60bc" -> "*121"
                    "*608_1A_80" -> if(address=="00") engine else "*90 128 10 11 12 13"
                    "*608_17_FF_FF" -> {
                        assertTrue(address!="00" || readable)
                        "*87 0"
                    }
                    "*607" -> { closes++; address=""; "*1" }
                    else -> {
                        check(command.startsWith("*66A_1_250_18DA") && address.isEmpty())
                        address=command.substring(15,17)
                        assertEquals("*66A_1_250_18DA"+address+"FA_18DAFA"+address+"_000_0",command)
                        "*256"
                    }
                }
            }){id,title,codes,identified->
                rows.add(id)
                assertTrue(title.startsWith("ЭБУ "))
                assertEquals(id!="00" || readable,identified)
                if(identified) assertEquals(emptyList<String>(),codes) else assertNull(codes)
            }
            assertEquals(listOf("00","0B","17","2F","30","1E","27"),rows.take(7))
            assertEquals(27,rows.distinct().size)
            assertEquals(27,closes)
        }
    }

    @Test fun rejectedOpenDoesNotSendDataOrBlockNextAddress(){
        val rows=mutableListOf<String>()
        ScaniaS6.scan({cmd->when(cmd){
            "*203" -> "*0 2498"
            "*20A" -> "*CDP+"
            "*200" -> "*1 987654"
            "*201" -> "*3201"
            "*60b" -> "*128"
            "*60bc" -> "*121"
            else -> { check(cmd.startsWith("*66A_")); "*!" }
        }}){id,_,codes,identified->rows.add(id);assertNull(codes);assertFalse(identified)}
        assertEquals(27,rows.size)
    }

    @Test fun catalogHintsDoNotChangeTheAddressOrIdentityCheck(){
        val hints=ScaniaS6.addresses().drop(7)
        assertEquals(20,hints.size)
        for(id in hints){
            val title=ScaniaS6.candidateTitle(id)
            assertTrue(title.startsWith("По каталогу") && title.endsWith(id))
            assertFalse(ScaniaS6.match(ScaniaS6.addresses().indexOf(id),"*90 128 65 66 67 68"))
        }
        assertTrue("OPC4 / OPC5" in ScaniaS6.candidateTitle("03"))
        assertTrue(runCatching{ScaniaS6.candidateTitle("FF")}.isFailure)
    }
}
