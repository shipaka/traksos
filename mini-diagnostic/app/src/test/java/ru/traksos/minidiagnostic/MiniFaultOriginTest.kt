package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFaultOriginTest {
    private fun board(rows:List<MiniScanBlock>,old:Set<String> = emptySet())=
        miniBlockBoard(rows,emptyList(),null,false,false,oldIds=old).items
    @Test fun obdKeepsBothServicesWithoutGuessingFromTheDescription(){
        val result=MiniObdCan.read(MiniObdVehicle.ACTROS,{cmd,_->when(cmd){
            "*650","*607"->"*1"
            "*203"->"*0 2447"
            "*652_9_8"->"*ISO 15765-4 (CAN 29-250)"
            "*608 02 01 00"->"*01 41 00 D8 3A 00 11"
            "*608 01 03"->"*01 43 01 06 50"
            "*608 01 07"->"*01 47 01 06 50"
            else->error(cmd)
        }})
        val row=result.blocks.single()
        val first=requireNotNull(miniDriverFault(row,0))
        val next=requireNotNull(miniDriverFault(row,1))
        assertEquals("P0650",first.code)
        assertEquals(first.code,next.code)
        val a=requireNotNull(first.origin)
        val b=requireNotNull(next.origin)
        assertTrue(a.method.contains("ISO 15765-4") && a.method.endsWith("03"))
        assertTrue(b.method.endsWith("07") && b.channel.contains("29 бит · 250"))
        val item=board(listOf(row)).single()
        assertTrue(MiniFaultOrigins.otherMethods(first,item).single().contains("07"))
        assertNull(miniDriverFault(row,0,true)?.origin)
        assertNull(row.copy(id="BS").originAt(0))
        assertNull(row.copy(codes=row.codes.reversed()).originAt(0))
        assertNull(row.copy(linkOnly=true).originAt(0))
        assertNull(row.copy(refused=true).originAt(0))
        assertNull(row.copy(origins=emptyList()).originAt(0))
        assertEquals(a,row.copy(complete=false,ecuIdentity=null,obdDescriptions=emptyMap()).originAt(0))
    }
    @Test fun activeAndStoredOnDifferentBusesRemainDistinct(){
        val dm=CdpJ1939Envelope.parseLogical("0B 00 FF 6E 00 03 02")
        val first=miniScanRows(CdpJ1939Route.CAN_3_11_250,dm,dm,true,true).single()
        val second=miniScanRows(CdpJ1939Route.CAN_6_14_500,dm,null,false,false).single()
        val active=requireNotNull(miniDriverFault(first,0))
        val stored=requireNotNull(miniDriverFault(first,1))
        assertTrue(requireNotNull(active.origin).method.endsWith("DM1 · PGN 65226"))
        assertTrue(requireNotNull(stored.origin).method.endsWith("DM2 · PGN 65227"))
        assertEquals("SA 0x0B · 3/11 · 250 кбит/с",first.originAt(1)?.channel)
        assertTrue(requireNotNull(second.originAt(0)).channel.contains("6/14 · 500"))
        val rows=listOf(first,second)
        val current=board(rows).first{it.id==first.id}
        assertEquals(2,MiniFaultOrigins.otherMethods(active,current).size)
        val old=board(rows,setOf(second.id))
        assertTrue(MiniFaultOrigins.otherMethods(active,old.first{it.id==first.id}).single().contains("DM2"))
        assertTrue(old.first{it.id==second.id}.peers.isEmpty())
        assertNull(first.copy(codes=emptyList()).originAt(0))
    }
    @Test fun onlyConfirmedAddressedListsRetainTheirMethod(){
        for(p in AddressedFaultProfile.entries){
            val row=MiniScanBlock(p.name,p.screenName,listOf("Код 4106"),true)
            assertNull(row.originAt(0))
            val source=MiniFaultOrigins.actros(row,p).originAt(0)
            assertEquals(p.name,p.canReadList,source!=null)
            if(source!=null){
                assertTrue(source.method.contains("K-line"))
                assertTrue(source.channel.contains("0x"+p.opening.split('_')[3]))
            }
        }
        val s6=MiniFaultOrigins.scania(MiniScanBlock("S6_00","EMS",listOf("Код 4106"),false),"00")
        assertTrue(requireNotNull(s6.originAt(0)).channel.contains("18DAFA00"))
        val p=AddressedFaultProfile.MR
        val mr=MiniFaultOrigins.actros(MiniScanBlock("MR",p.screenName,listOf("Код 4106"),true),p)
        assertTrue(MiniFaultOrigins.peers(listOf(s6,mr),emptySet()).isEmpty())
        val s=CdpBtBenchProfile.SCANIA_S_COORDINATOR
        val row=MiniFaultOrigins.scaniaS(MiniScanBlock(s.name,s.title,listOf("Код 4106"),true),s)
        assertTrue(requireNotNull(row.originAt(0)).channel.startsWith("1CDA27FA → 1CDAFA27"))
        val tebs=miniKnorrBlocks("PARTIAL","09 02 11 0A",false,listOf(143,115)).single()
        assertTrue(requireNotNull(tebs.originAt(1)).channel.startsWith("4F0 → 4F1"))
        assertNull(tebs.originAt(1)?.comparisonKey)
    }
}
