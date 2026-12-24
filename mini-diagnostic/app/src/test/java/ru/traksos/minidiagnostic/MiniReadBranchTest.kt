package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniReadBranchTest {
    @Test fun explicitBranchesNeverFallBackToAnotherProtocol(){
        val network=MiniAutoRead.Network(setOf(CdpJ1939Route.CAN_6_14_250))
        val direct=MiniAutoRead.Direct(listOf(AddressedFaultProfile.MR))
        val link=MiniAutoRead.Link(AddressedFaultProfile.FM)
        assertTrue(MiniReadBranch.AUTO.permits(network))
        assertTrue(MiniReadBranch.AUTO.permits(direct))
        assertTrue(MiniReadBranch.OEM.permits(direct))
        assertTrue(MiniReadBranch.OEM.permits(link))
        assertFalse(MiniReadBranch.OEM.permits(network))
        assertTrue(MiniReadBranch.NETWORK.permits(network))
        assertFalse(MiniReadBranch.NETWORK.permits(direct))
        assertFalse(MiniReadBranch.NETWORK.permits(link))
        assertTrue(MiniReadBranch.entries.all{it.permits(MiniAutoRead.Blocked("NO_EXACT_BINDING"))})
    }

    @Test fun groupsPreserveEverySourceAndNeverAssignAnUnknownEcu(){
        val a=MiniScanBlock(CdpJ1939Route.CAN_6_14_250.name+"/0","Двигатель",listOf("A"),true,networkSystem=TruckSystem.ENGINE)
        val b=a.copy(id=CdpJ1939Route.CAN_6_14_500.name+"/0",codes=listOf("B"))
        val oem=MiniScanBlock("MR","Двигатель",listOf("C"),true)
        val scania=MiniScanBlock("S6_00","Двигатель EMS S6",listOf("D"),true)
        val unknown=MiniScanBlock("S6_0B","ЭБУ 0B · другая версия",listOf("E"),false)
        val rows=listOf(a,b,oem,scania,unknown)
        val groups=miniReadGroups(rows)
        assertEquals(listOf(a,b,oem,scania),groups[TruckSystem.ENGINE.title])
        assertEquals(listOf(unknown),groups["Неопознанные блоки"])
        assertEquals(rows.map{it.id}.toSet(),groups.values.flatten().map{it.id}.toSet())
        assertNotEquals(a.readSourceLabel(),b.readSourceLabel())
        assertNotEquals(oem.readSourceLabel(),scania.readSourceLabel())
        assertEquals(listOf("A","B","C","D","E"),groups.values.flatten().flatMap{it.codes})
    }
}
