package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniIncompleteProfilesTest {
    @Test fun everyWildcardIsAccountedFor(){
        val groups=MiniIncompleteProfiles.groups
        assertEquals(429,groups.values.flatten().sumOf{it.count})
        val mid=groups.getValue(MiniIncompleteProfiles.Kind.MID_CANDIDATE)
        assertEquals(293,mid.sumOf{it.count})
        assertEquals(28,mid.map{it.id}.distinct().size)
        val can=groups.getValue(MiniIncompleteProfiles.Kind.CAN_SHAPE)
        assertEquals(127,can.sumOf{it.count})
        assertEquals(75,can.map{it.id}.distinct().size)
        assertTrue(can.none{it.id.startsWith("18DAFA")})
        assertEquals(5,groups.getValue(MiniIncompleteProfiles.Kind.NONSTANDARD).sumOf{it.count})
        assertEquals(4,groups.getValue(MiniIncompleteProfiles.Kind.SHORT).sumOf{it.count})
    }
    @Test fun explicitFirstConnectionOnly(){
        var checked=0
        for(option in MiniIncompleteProfiles.variants){
            val make=TruckCatalog.candidates.single{it.maker==option.make}
            fun select(model:String,y:Int)=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,make,model,y,null))
            assertEquals(option.years.toList().reversed(),MiniReadModels.years(option.make,option.label))
            for(year in option.years){
                val base=select(option.base,year)
                assertEquals(option,MiniIncompleteProfiles.alternative(base))
                assertTrue(MiniReadModels.routes(base).isEmpty())
                val v=select(option.label,year)
                assertEquals(option,MiniIncompleteProfiles.exact(v))
                val routes=MiniReadModels.routes(v)
                if(option.nine){
                    assertEquals(MiniAutoRead.Network(setOf(CdpJ1939Route.CAN_6_14_250)),MiniAutoRead.resolve(v,null,routes))
                    assertFalse(MiniSelectedSae.requiresDocumentConfirmation(v))
                }else {
                    assertTrue(routes.isEmpty())
                    assertEquals(MiniNetworkCoverage.CONFIRM,MiniNetworkCoverageIndex.status(v.make,v.model,year))
                    val offer=requireNotNull(MiniSelectedSae.offer(v))
                    val selected=listOf(CdpJ1939Route.CAN_6_14_250)
                    assertEquals(selected,offer.routes)
                    assertFalse(offer.allows(selected,false,false))
                    assertTrue(offer.allows(selected,true,false))
                    for(branch in listOf(MiniReadBranch.AUTO,MiniReadBranch.NETWORK)){
                        assertTrue(MiniSelectedSae.requiresDocumentDialog(v,branch))
                        assertTrue(branch.resolve(v,null,routes,null,false) is MiniAutoRead.Blocked)
                    }
                    assertFalse(MiniSelectedSae.requiresDocumentDialog(v,MiniReadBranch.OEM))
                    assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
                }
                assertTrue(MiniReadModels.routes(v.forSystem(TruckSystem.BRAKES)).isEmpty())
                assertNull(MiniAutocomMatrix.card(v,emptyList()))
                checked++
            }
            for(y in listOf(option.years.first-1,option.years.last+1)){
                if(y !in TruckReadChoice.years){
                    assertNull(MiniSelectedRead.truck(VehicleKind.TRUCK,make,option.label,y,null))
                    continue
                }
                val wrongYear=select(option.label,y)
                assertTrue(MiniReadModels.routes(wrongYear).isEmpty())
                if(!option.nine){
                    assertTrue(MiniSelectedSae.documentCandidateAlias(wrongYear))
                    assertNull(MiniSelectedSae.offer(wrongYear))
                    assertTrue(MiniNinePinRead.availableLines(wrongYear,false).isEmpty())
                    assertNull(MiniAutocomMatrix.card(wrongYear,listOf(CdpJ1939Route.CAN_6_14_250)))
                }
            }
        }
        assertEquals(183,checked)
    }

    @Test fun t69ConfirmedRouteUsesExistingDmReader(){
        val make=TruckCatalog.candidates.single{it.maker=="MAN"}
        val variants=MiniIncompleteProfiles.variants.filter{it.make=="MAN" && it.base in setOf("TGA","TGM","TGL")}
        assertEquals(3,variants.size)
        for(option in variants){
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,make,option.label,2008,null))
            val plan=requireNotNull(MiniDriverPlan.forTruck(v))
            assertTrue("T69" in requireNotNull(MiniConnectionSourceNote.note(plan)))
            val route=plan.steps(true).filterIsInstance<MiniDriverStep.Network>().single().route
            val sent=mutableListOf<String>()
            val result=CdpJ1939ReferenceSession.run({frame,_->
                val cmd=frame.decodeToString().trim()
                sent.add(cmd)
                when(cmd){
                    "*607" -> "1"
                    "*65B_6E_250" -> "2"
                    "*608V00_FE_CA","*608V00_FE_CB" -> "00 00 FF 00 00 00 00"
                    else -> error(cmd)
                }
            },activeDm1Only=true,route=route,includeStored=true)
            assertEquals(listOf("*607","*65B_6E_250","*608V00_FE_CA","*608V00_FE_CB","*607"),sent)
            assertTrue(result.failure==null && result.closeConfirmed)
        }
    }

    @Test fun manX200CannotSelectAnOemProfileOrAnotherSpeed(){
        val truck=TruckCatalog.candidates.single{it.maker=="MAN"}
        val variants=MiniIncompleteProfiles.variants.filter{it.make=="MAN"}
        assertEquals(setOf("TGX","TGS","TGA","TGM","TGL"),variants.map{it.base}.toSet())
        for(option in variants)for(year in option.years){
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,truck,option.label,year,null))
            val offer=requireNotNull(MiniSelectedSae.offer(v))
            assertTrue(v.addressedProfiles().isEmpty())
            assertFalse(offer.allows(listOf(CdpJ1939Route.CAN_6_14_500),true,false))
            assertTrue("SELECTED_SAE_MAN_X200_J1939_614_250" in offer.events(offer.routes,true,false))
            assertTrue(MiniReadBranch.OEM.resolve(v,null,offer.routes,null,false) is MiniAutoRead.Blocked)
            assertTrue(MiniReadBranch.NETWORK.resolve(v,null,offer.routes,null,false) is MiniAutoRead.Network)
            assertNull(MiniIncompleteProfiles.years("MAN",option.label.replace("16","12")))
            assertNull(MiniIncompleteProfiles.years("Volvo",option.label))
        }
    }
}
