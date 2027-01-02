package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniFleetPortsTest {
    private val models by lazy { MiniRouteCatalog.models.associateBy { it.make to it.model } }
    private fun plans(make:String,key:String,y:Int)=models.getValue(make to key)
        .editions.singleOrNull { it.year==y }?.plans.orEmpty()

    @Test fun workshopChecksOneLineAndCannotReuseConsentOnAnotherRate(){
        for(e in MiniFleetPorts.service) for(y in e.years){
            val label=e.make+" "+e.model+" "+y+" "+e.scope
            val all=plans(e.make,e.model,y)
            val manual=all.filter { it.diagram?.scope==e.scope }
            assertEquals(label,e.routes,manual.map{it.diagram?.route})
            val refs=MiniDiagnosticSources.forYear(e.make,e.model,y)
            assertTrue(label,refs.any{it.scope==e.label && it.url.startsWith("https://")})
            assertTrue(label,refs.any{it.kind==MiniDiagnosticSources.Kind.WIRING})
            for(p in manual){
                val d=requireNotNull(p.diagram)
                assertTrue(label,p.permitted(true) && !p.permitted(false))
                assertTrue(label,e.label in p.requirement && p.extra.isEmpty())
                assertEquals(label,listOf(d.step),p.steps(true))
                assertEquals(label,listOf("*608V00_FE_CA","*608V00_FE_CB"),
                    MiniReadCommands.routes(d.step).single().commands.takeLast(2))
                assertFalse(label,p.copy(requirement="").permitted(true))
                assertFalse(label,p.copy(primary=listOf(d.step.copy(route=CdpJ1939Route.CAN_3_11_250))).current())
            }
            if(e.scope.startsWith("SHOP_")){
                assertTrue(label,all.all{it.requiresMaster})
                assertTrue(label,MiniDriverSockets.project(manual).isEmpty())
                if(manual.size==2)assertFalse(label,manual.first().copy(primary=manual.last().primary).current())
            }else{
                val driver=all.single{it.socket!=null}
                assertTrue(label,driver.permitted(false) && driver.primary==manual.single().primary)
                assertTrue(label,"C" in driver.requirement && "D" in driver.requirement)
            }
            for(other in listOf(e.years.first-1,e.years.last+1)){
                if(MiniFleetPorts.service.none{it.make==e.make && it.model==e.model && it.scope==e.scope && other in it.years})
                    assertTrue(label,plans(e.make,e.model,other).none{it.diagram?.scope==e.scope})
            }
        }
    }

    @Test fun earlyScaniaNeedsDirectCableAndLaterAdapterNeedsIndependentEvidence(){
        for((key,y,unit) in listOf(Triple("480",2012,"DC13 110"),Triple("490",2014,"DC13"),Triple("R580LA6X2",2015,"427 кВт"))){
            val direct=plans("Scania",key,y).single{MiniDriverStep.Scania in it.primary}
            assertTrue(direct.permitted(false))
            assertFalse(MiniDriverSockets.specialScania(direct))
            assertTrue(unit in direct.requirement && "6/14" in direct.requirement)
            assertFalse(ScaniaS6.supports("Scania",key,y-1))
            assertFalse(ScaniaS6.supports("Scania",key,y+1))
        }
        val adapter=plans("Scania","450",2018)
        assertTrue(adapter.isNotEmpty())
        for(p in adapter){
            assertTrue(MiniDriverSockets.specialScania(p))
            assertTrue(p.requirement,"контакт 5" in p.requirement && "K1" in p.requirement)
        }
        assertTrue(plans("Scania","124",2000).isEmpty())
    }

    @Test fun dcOnlyUsesEngineAndTheSpecificEightPinHarness(){
        for((model,y) in listOf("FL608" to 2000,"FM10" to 1998,"FM7" to 2001)){
            val p=plans("Volvo",model,y).single{it.isVolvo && it.socket!=null}
            assertEquals("J80",(p.primary.single() as MiniDriverStep.Volvo).key)
            assertTrue("EB25 → DC2" in p.requirement && "EB26 → DC3" in p.requirement)
            assertTrue(MiniDiagnosticSources.forYear("Volvo",model,y).any{"9600" in it.fact})
        }
        assertTrue(plans("Volvo","FM7",2002).none{it.isVolvo})
        assertTrue(plans("Volvo","FL608",2001).none{it.isVolvo})
        assertTrue(plans("Volvo","FM104",2007).none{it.isVolvo})
    }

    @Test fun bareFordIndexIsNotAnAutomaticFSeriesSelection(){
        val p=plans("Ford","350",2014).single()
        assertTrue(p.requiresMaster && p.permitted(true) && !p.permitted(false))
        assertTrue("W3B6" in p.requirement && "C251" in p.requirement && "Transit" in p.requirement)
        assertTrue(MiniDriverSockets.project(listOf(p)).isEmpty())
        assertTrue(plans("Ford","350",2015).isEmpty())
        val h=plans("Hyundai","H350",2018).single()
        assertTrue(h.requiresMaster && !h.permitted(false) && "W1/E6D1S2R1N" in h.requirement)
        assertTrue(plans("Hyundai","H350",2017).isEmpty())
        val van=plans("Chevrolet","Chevy Van",2009).single()
        assertTrue(van.requiresMaster && "Baytech" in van.requirement && !van.permitted(false))
        assertTrue(plans("Chevrolet","Chevy Van",2008).isEmpty())
        assertTrue(plans("Volvo","NL12",1995).isEmpty())
        assertTrue(MiniDiagnosticSources.forYear("Volvo","NL12",1995).any{"вспышки" in it.fact})
    }

    @Test fun badgesDoNotExtendAddressProfilesToNeighbouringYears(){
        for((make,key,profile,year) in listOf(
            listOf("Mercedes-Benz","3553","MB_64","2019"),
            listOf("IVECO","70","IVECO_DAILY_70C21","2021"))){
            val y=year.toInt()
            assertTrue(plans(make,key,y).any{MiniAddressApplications.key(it)==profile})
            assertTrue(MiniAddressApplications.matches(profile,key,y))
            assertFalse(MiniAddressApplications.matches(profile,key,y-1))
            assertFalse(MiniAddressApplications.matches(profile,key,y+1))
        }
        val accelo=plans("Mercedes-Benz","1317",2023)
        assertEquals(2,accelo.size)
        assertTrue(accelo.all{it.requiresMaster && it.diagram!=null && "Accelo" in it.requirement &&
            "P8" in it.requirement && MiniAddressApplications.key(it)==null})
        assertTrue(plans("Mercedes-Benz","1317",2022).isEmpty())
        assertTrue(plans("MAN","F2000",1999).isEmpty())
    }
}
