package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class CdpJ1939EmissionInfoTest {
    private val group=ExtraSnapshot.OBD_FAULTS
    private val zero=listOf(0,0,0,0)
    private val modern=listOf(0x6E,0,3,2)
    private val legacy=listOf(0x6E,0,3,0x80)
    private val unavailable=listOf(0xFF,0xFF,0xE1,0x7F)
    private val filler=List(4){255}
    private val freeze="03 0C 6E 00 03 02 F2 32 40 1F 4B 82 00 50"
    private fun wire(payload:List<Int>,sa:Int=3)=(listOf(sa)+payload).joinToString(" "){
        it.toString(16).uppercase().padStart(2,'0')
    }
    private fun rows(payload:List<Int>,pgn:Int=65231)=requireNotNull(group.decode(pgn,wire(payload),setOf(3)))
    private fun read(raw:String,pgn:Int=65231)=group.decode(pgn,raw,setOf(3))
    private fun hasZero(rows:List<String>)=rows.any{"кодов в этом списке: 0" in it}

    @Test fun categoriesRetainTheirOwnSourceSpnFmiAndOccurrence(){
        val expected=listOf(65231 to "DM6 · ожидающие",65236 to "DM12 · ошибки",
            64949 to "DM23 · ошибки, ранее",64898 to "DM27 · все ожидающие",64896 to "DM28 · постоянные")
        assertEquals(expected.map{it.first}+65229,group.keys)
        for((pgn,label) in expected){
            val result=rows(listOf(0x40,0xFF)+modern+listOf(255,255),pgn)
            assertTrue(result.all{it.startsWith(label) && "PGN $pgn · SA 03" in it})
            assertTrue(result.any{"SPN 110 · FMI 3 · счётчик повторений: 2" in it})
            assertFalse(result.any{"активные" in it || "частичный" in it})
            assertFalse(hasZero(result))
        }
    }

    @Test fun onlyOneExplicitZeroRecordConfirmsAnEmptyCategoryRegardlessOfLamps(){
        for(pgn in group.keys.filterNot{it==MiniJ1939Freeze.DM4}){
            for(padding in listOf(emptyList(),listOf(255,255)))
                assertTrue(hasZero(rows(listOf(0x40,0xFF)+zero+padding,pgn)))
            val lampOnly=rows(listOf(0x40,0xFF),pgn)
            assertTrue(lampOnly.single().contains("только состояние ламп"))
            assertFalse(hasZero(lampOnly))
            val unknown=rows(listOf(0,0xFF)+filler+listOf(255,255),pgn)
            assertTrue(unknown.any{"число кодов неизвестно" in it})
            assertFalse(hasZero(unknown))
            val mixed=rows(listOf(0,0xFF)+zero+modern,pgn)
            assertTrue(mixed.any{"список частичный" in it})
            assertTrue(mixed.any{"SPN 110" in it})
            assertFalse(hasZero(mixed))
            assertFalse(hasZero(rows(listOf(0,0xFF)+zero+zero,pgn)))
        }
    }

    @Test fun partialRecordsKeepDecodedCodesAndSeparateUnresolvedCounts(){
        val unknownOccurrence=listOf(0x6E,0,3,0x7F)
        val result=rows(listOf(0,0xFF)+unknownOccurrence+legacy+unavailable+filler+zero,64896)
        assertTrue(result.any{"декодировано кодов: 1 · список частичный" in it})
        assertTrue(result.any{"SPN 110 · FMI 3 · счётчик повторений: недоступен" in it})
        assertTrue(result.any{"методом кодирования CM: 1 · SPN не определён" in it})
        assertTrue(result.any{"записей с недоступным SPN: 1" in it})
        assertTrue(result.any{"записей заполнения FF: 1" in it})
        assertTrue(result.any{"нулевых записей в составном списке: 1" in it})
        assertFalse(hasZero(result))
        val oldOnly=rows(listOf(0,0xFF)+legacy)
        assertTrue(oldOnly.any{"число кодов неизвестно" in it})
        assertFalse(hasZero(oldOnly))
    }

    @Test fun sourceScopeMissingAndInvalidRepliesNeverBecomeZero(){
        val own=wire(listOf(0,0xFF)+modern)
        val other=wire(listOf(0,0xFF,0x09,0x03,1,1),sa=4)
        val result=requireNotNull(read("$own&$other&#"))
        assertTrue(result.any{"SA 03 · SPN 110" in it})
        assertTrue(result.any{"источники вне DM1: 04" in it})
        assertFalse(result.any{"SPN 777" in it})
        assertTrue(result.any{"частей ответа без данных: 1" in it})
        assertFalse(hasZero(result))
        assertTrue(requireNotNull(read("#")).single().contains("ответ не получен"))
        for(raw in listOf("FF","!",own+"\r","$own&$own",own+"&04 00 FF 01",
            wire(listOf(0,0xFF)+modern,254),"03 00 FF 01","03 00 #FF",""))assertNull(read(raw))
        assertNull(group.decode(65231,own,emptySet()))
        assertNull(group.decode(65231,own,setOf(254)))
        assertNull(group.decode(65226,own,setOf(3)))
    }

    @Test fun assembledPayloadLimitAppliesAlsoToUnassociatedSources(){
        val maximum=listOf(0,0xFF)+List(445){modern}.flatten()
        val tooLong=maximum+modern
        assertEquals(1782,maximum.size)
        assertNotNull(read(wire(maximum)))
        assertNull(read(wire(tooLong)))
        assertNull(read(wire(listOf(0,0xFF)+modern)+"&"+wire(tooLong,4)))
    }

    @Test fun onlyConfirmedSourcesHaveSnapshotsAndTheWholeReplyMustBeValid(){
        val other=freeze.replaceFirst("03","04").replaceFirst("6E","6F")
        val result=requireNotNull(read("$freeze&$other&#",65229))
        assertTrue("SA 03 · стоп-кадр 1 · SPN 110 · FMI 3" in result.first())
        assertTrue("1000 об/мин" in result.first() && "90 °C" in result.first())
        assertTrue(result.any{"вне DM1: 04" in it} && result.any{"ответ не получен" in it})
        assertFalse(result.any{"SPN 111" in it})
        assertTrue(requireNotNull(read("03 00 00 00 00 00 FF FF FF",65229)).single().contains("стоп-кадров нет"))
        for(bad in listOf("$freeze&$freeze",freeze.dropLast(3),"$freeze&04 00 FF 00",
            freeze.replaceFirst("03","FE"),"03 00 FF 00 00 00 00","!","FF",""))
            assertNull(read(bad,65229))
    }

    @Test fun referenceSessionRequestsFiveCategoriesThenDm4AfterCompleteDm1(){
        val sent=mutableListOf<String>()
        val requests=listOf("*608V00_FE_CF","*608V00_FE_D4","*608V00_FD_B5","*608V00_FD_82","*608V00_FD_80","*608V00_FE_CD")
        assertTrue(group.shortProfile)
        assertEquals(requests,group.keys.map(group::request))
        val report=CdpJ1939ReferenceSession.run({frame,_->
            val command=frame.decodeToString().trim();sent.add(command)
            when(command){
                "*607" -> "1"
                "*65B_6E_250" -> "2"
                "*608V00_FE_CA" -> wire(listOf(0,0xFF)+zero+listOf(255,255))
                "*608V00_FE_CD" -> freeze
                in requests -> wire(listOf(0,0xFF)+modern)
                else -> error(command)
            }
        },activeDm1Only=true,includeParameters=true,extra=group)
        assertEquals(listOf("*607","*65B_6E_250","*608V00_FE_CA")+requests+listOf("*607"),sent)
        assertNull(report.failure)
        assertTrue(report.closeConfirmed && report.parameters.isEmpty())
        assertEquals(5,report.additional.count{"SA 03 · SPN 110" in it})
        assertTrue("DM4" in report.additional.last() && "80 км/ч" in report.additional.last())
        assertEquals(setOf(CdpEmissionRead.DM1),report.results.keys)
    }

    @Test fun rejectedDm4DoesNotInvalidateEarlierLists(){
        val report=CdpJ1939ReferenceSession.run({frame,_->
            when(val cmd=frame.decodeToString().trim()){
                "*607"->"1"
                "*65B_6E_250"->"2"
                "*608V00_FE_CA"->wire(listOf(0,0xFF)+modern)
                "*608V00_FE_CD"->freeze.dropLast(3)
                else->if(group.permits(cmd))wire(listOf(0,0xFF)+modern) else error(cmd)
            }
        },activeDm1Only=true,includeParameters=true,extra=group)
        assertTrue(report.closeConfirmed && report.failure==null)
        assertEquals(5,report.additional.count{"SA 03 · SPN 110" in it})
        assertTrue("DM4 не подтверждены" in report.additional.last())
        val row=identifiedNetworkRows(CdpJ1939Route.CAN_6_14_250,report,false,true).single()
        assertTrue(row.listRead && row.codes.size==1)
    }

    @Test fun malformedCategoryStopsLaterRequestsAndKeepsEarlierDecodedCodes(){
        val sent=mutableListOf<String>()
        val report=CdpJ1939ReferenceSession.run({frame,_->
            val command=frame.decodeToString().trim();sent.add(command)
            when(command){
                "*607" -> "1"
                "*65B_6E_250" -> "2"
                "*608V00_FE_CA" -> wire(listOf(0,0xFF)+zero)
                group.request(65231) -> wire(listOf(0,0xFF)+modern+legacy)
                group.request(65236) -> "03 00 FF 01"
                else -> error(command)
            }
        },activeDm1Only=true,includeParameters=true,extra=group)
        assertEquals(listOf("*607","*65B_6E_250","*608V00_FE_CA",group.request(65231),group.request(65236),"*607"),sent)
        assertEquals("EXTRA_INVALID",report.failure)
        assertTrue(report.closeConfirmed)
        assertTrue(report.additional.any{"DM6" in it && "SPN 110" in it})
        assertTrue(report.additional.any{"список частичный" in it})
        assertFalse(report.additional.any{"DM23" in it || "DM27" in it || "DM28" in it})

        val incomplete=CdpJ1939ReferenceSession.run({frame,_->
            when(val command=frame.decodeToString().trim()){
                "*607" -> "1"
                "*65B_6E_250" -> "2"
                "*608V00_FE_CA" -> "03 00 FF"
                else -> error(command)
            }
        },activeDm1Only=true,includeParameters=true,extra=group)
        assertEquals("DM1_INCOMPLETE",incomplete.failure)
        assertTrue(incomplete.additional.isEmpty() && incomplete.closeConfirmed)
    }
}
