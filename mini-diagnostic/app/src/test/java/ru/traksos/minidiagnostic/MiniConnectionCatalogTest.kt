package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniConnectionCatalogTest {
    private val db=MiniConnectionCatalog
    @Test fun exactCoverage(){
        assertEquals(19,db.routes.size)
        assertEquals(9,db.routes.count{it.field})
        assertEquals(8,db.routes.count{it.primary})
        assertEquals(2,db.trailers.size)
        for(r in db.routes){
            val p=r.profile
            assertEquals(p.opening,r.adapter.opening)
            assertEquals(p.closing,r.adapter.closing)
            assertEquals(p.next,r.diagnostic.next)
            if(r.field)assertNotNull(r.bus)
            if(r.restriction!=null)assertFalse(r.field)
            p.models.forEach{m->assertTrue(r in db.lookup(requireNotNull(p.make),m,requireNotNull(p.year)))}
            r.diagnostic.fallback?.let{q->
                val second=db.route(q)
                assertFalse(second.primary)
                assertTrue(second.field)
                assertEquals(p.make,q.make)
                assertEquals(p.models,q.models)
                assertEquals(p.year,q.year)
                assertEquals(r.system,second.system)
                assertNull(second.diagnostic.fallback)
            }
        }
    }
    @Test fun exactVehicleAndSystem(){
        val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate("Volvo",listOf("FH4")),"FH4",2019,null))
        val plan=db.plan(v)
        assertEquals(v.addressedProfiles(),plan.blocks)
        assertEquals(MiniSelectedSae.offer(v),plan.sae)
        assertEquals(MiniScaniaRead.supported(v),plan.scania)
        assertEquals(2,db.choices(v).size)
        assertEquals(listOf(CdpBtBenchProfile.VOLVO_FH4_EBS),db.choices(v.forSystem(TruckSystem.BRAKES)))
        assertTrue(db.choices(v.forSystem(TruckSystem.SUSPENSION)).isEmpty())
        assertTrue(db.lookup("Volvo","FH4",2018).isEmpty())
        assertTrue(db.lookup("Renault Trucks","FH4",2019).isEmpty())
        assertTrue(db.lookup("Volvo","FM12",2003).single().restriction!!.contains("кабель"))
        assertTrue(db.lookup("Scania","G",2013).all{it.reader==MiniConnectionCatalog.Reader.SCANIA_G})
        assertTrue(db.lookup("Isuzu","F series",2016).single{it.primary}.diagnostic.list==null)
    }
}
