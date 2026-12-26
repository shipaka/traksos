package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFirstReadTest {
    private val make=TruckCatalog.candidates.single{it.maker=="КамАЗ"}
    private fun truck(model:String,year:Int)=requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,make,model,year,null))
    @Test fun directObdAliasStillRequiresDocumentConfirmation(){
        for((base,first) in listOf("65111" to 2012,"Компас 5" to 2023)){
            val name=make.families.single{it==base+" · штатный OBD J1939 напрямую"}
            assertEquals((2026 downTo first).toList(),MiniReadModels.years(make.maker,name))
            for(year in first..2026){
                val v=truck(name,year)
                val lines=MiniReadModels.routes(v)
                assertTrue(lines.isEmpty())
                assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(v.make,v.model,year))
                val offer=requireNotNull(MiniSelectedSae.offer(v))
                val route=listOf(CdpJ1939Route.CAN_6_14_250)
                assertEquals(route,offer.routes)
                assertFalse(offer.allows(route,false,false))
                assertTrue(offer.allows(route,true,false))
                for(branch in listOf(MiniReadBranch.AUTO,MiniReadBranch.NETWORK)){
                    assertTrue(MiniSelectedSae.requiresDocumentDialog(v,branch))
                    assertTrue(branch.resolve(v,null,lines,null,false) is MiniAutoRead.Blocked)
                }
                assertFalse(MiniSelectedSae.requiresDocumentDialog(v,MiniReadBranch.OEM))
                assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
                assertTrue(MiniReadModels.routes(v.forSystem(TruckSystem.ENGINE)).isEmpty())
                assertTrue(MiniFirstRead.hasVariant(truck(base,year)))
                assertTrue(MiniReadModels.routes(truck(base,year)).isEmpty())
            }
            val wrongYear=truck(name,first-1)
            assertTrue(MiniReadModels.routes(wrongYear).isEmpty())
            assertTrue(MiniSelectedSae.documentCandidateAlias(wrongYear))
            assertNull(MiniSelectedSae.offer(wrongYear))
            assertTrue(MiniNinePinRead.availableLines(wrongYear,false).isEmpty())
            assertNull(MiniAutocomMatrix.card(wrongYear,listOf(CdpJ1939Route.CAN_6_14_250)))
            assertNull(MiniFirstRead.years("МАЗ",name))
            assertNull(MiniFirstRead.years(make.maker,name+" "))
        }
    }
    @Test fun noInferredRouteForNeighbouringModels(){
        for(name in listOf("65115","65116","Компас 6","Компас 9","5490","К5")){
            val v=truck(name,2024)
            assertFalse(MiniFirstRead.hasVariant(v))
            assertTrue(MiniReadModels.routes(v).isEmpty())
            assertTrue(MiniAutoRead.resolve(v,null,MiniReadModels.routes(v)) is MiniAutoRead.Blocked)
        }
    }
}
