package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniPublishedManualContextTest {
    private fun context(source:String="3",kind:String="truck",make:String="TEST",model:String="T1",
        year:String="2022",generation:String="G2",variant:String="V1",system:String="EDC") =
        MiniPublishedManualContext.create(source,kind,make,model,year,generation,variant,system)

    @Test fun requiresExplicitDecimalSourceAndKnownYear(){
        assertEquals(0,context(source="0")!!.first)
        assertEquals(253,context(source="253")!!.first)
        for(s in listOf("","-1","+3","254","0x03","3.0","0003","3 4"))assertNull(s,context(source=s))
        for(y in listOf("","22","1979","2101","20xx"))assertNull(y,context(year=y))
    }

    @Test fun normalizesInputButNeverInventsMissingScope(){
        val (sa,v)=context(source=" 003 ",make=" TEST ",model=" T1 ",generation=" ")!!
        assertEquals(3,sa);assertEquals("TEST",v.make);assertEquals("T1",v.model);assertNull(v.generation)
        assertNull(context(make=""));assertNull(context(model="unknown"))
        assertNull(context(variant="*"));assertNull(context(system="неизвестно"))
        assertNull(context(generation="SCOPE-SHA256:TEST"))
        assertNull(context(variant="V".repeat(181)))
    }

    @Test fun kindRemainsExplicitAndSeparate(){
        assertEquals("truck",context()!!.second.kind)
        assertEquals("trailer",context(kind="trailer")!!.second.kind)
        assertNull(context(kind="component"));assertNull(context(kind=""))
    }

    @Test fun manualSourceDoesNotEnrichUnassignedDm(){
        val (sa,v)=context()!!
        val now=1796238000L
        val row=MiniPublishedRow("synthetic","a","a".repeat(64),"171:20","Тест",
            "https://example.invalid/manual","test","https://example.invalid/evidence",
            "truck","TEST","T1","G2","V1","EDC",2020,2025)
        val catalog=MiniPublishedCatalog(7,now-1,now+60,listOf(row))
        val ctx=MiniPublishedDmContext(catalog,mapOf(sa to v),now)
        val raw="00FFAB001401FFFF"
        assertEquals(1,TruckOfflineReview.decode(TruckOfflineProtocol.DM2,raw,"3",ctx).publishedReferences.size)
        assertTrue(TruckOfflineReview.decode(TruckOfflineProtocol.DM2,raw,"4",ctx).publishedReferences.isEmpty())
        assertTrue(TruckOfflineReview.decode(TruckOfflineProtocol.DM2,raw,"3",ctx.copy(now=now+60)).publishedReferences.isEmpty())
    }
}
