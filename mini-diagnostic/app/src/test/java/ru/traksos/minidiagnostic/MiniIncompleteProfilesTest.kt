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
                assertEquals(MiniAutoRead.Network(setOf(CdpJ1939Route.CAN_6_14_250)),MiniAutoRead.resolve(v,null,routes))
                assertTrue(MiniReadModels.routes(v.forSystem(TruckSystem.BRAKES)).isEmpty())
                assertNull(MiniAutocomMatrix.card(v,emptyList()))
                checked++
            }
            for(y in listOf(option.years.first-1,option.years.last+1)){
                val v=MiniSelectedRead.truck(VehicleKind.TRUCK,make,option.label,y,null)
                if(y in TruckReadChoice.years)assertNotNull(v) else assertNull(v)
                assertTrue(MiniReadModels.routes(v).isEmpty())
            }
        }
        assertEquals(164,checked)
    }
    @Test fun manNeverInfersCanFromKwpOrAPartialSystemId(){
        val man=TruckCatalog.candidates.single{it.maker=="MAN"}
        val options=MiniIncompleteProfiles.variants.filter{it.make=="MAN"}
        assertEquals(setOf("TGX","TGS"),options.map{it.base}.toSet())
        for(o in options){
            assertEquals("MAN_X200_J1939_614_250",o.event)
            assertNull(MiniIncompleteProfiles.years("Volvo",o.label))
            assertTrue(o.label in man.families)
            assertNull(MiniIncompleteProfiles.years("MAN",o.label.replace("16","12")))
            assertNull(MiniIncompleteProfiles.years("MAN",o.label.replace("250","500")))
        }
    }
}
