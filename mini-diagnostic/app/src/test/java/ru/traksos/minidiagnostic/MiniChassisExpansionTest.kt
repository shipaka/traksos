package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniChassisExpansionTest {
    private val catalog by lazy { MiniRouteCatalog.models.associateBy { it.make to it.model } }
    private fun plans(make:String,model:String,y:Int)=catalog.getValue(make to model)
        .editions.singleOrNull { it.year==y }?.plans.orEmpty()

    @Test fun traxonUsesTheSeparateConnectorAndOnlyTheListedC7hConfigurations(){
        val plan=MiniUdsAuto.plans.getValue("SINOTRUK_TRAXON")
        for(key in listOf("ZZ3256V384ME","ZZ3316V306ME","ZZ4186V391HE","ZZ4256V364HE")){
            val name="C7H "+key
            for(year in 2022..2026){
                val valid=year in 2023..2025
                val selected=plans("SITRAK",name,year)
                val vehicle=MiniGarageVehicle("1","SITRAK",name,"",year)
                assertEquals(valid,MiniProtocolGuide.matches(vehicle,plan))
                assertEquals(valid,plan in selected)
                if(valid){
                    assertSame(plan,selected.single())
                    assertTrue(plan.permitted(false))
                    assertTrue("CAN2" in plan.requirement && "17 H" in plan.requirement && "19 L" in plan.requirement)
                    assertTrue("MC13.48-50" in plan.requirement && "МКПП" in plan.requirement)
                    val target=(plan.primary.single() as MiniDriverStep.Uds).target
                    assertEquals("18DA03F0",target.tx)
                    assertEquals("18DAF003",target.rx)
                    assertEquals(MiniUdsTraxon.opening,target.opening)
                }
                for(brand in listOf("Sinotruk","HOWO","FAW"))
                    assertFalse(MiniProtocolGuide.matches(MiniGarageVehicle("1",brand,name,"",year),plan))
            }
        }
        for(name in listOf("C7H","C7H MAX","C7H ZZ3406V365ME","C7H ZZ3486V307ME","HTEA2","C7H ZZ4186V391HE AB"))
            assertFalse(MiniProtocolGuide.matches(MiniGarageVehicle("1","SITRAK",name,"",2024),plan))
        assertTrue(MiniProtocolGuide.matches(MiniGarageVehicle("1","Sinotruk","HTEA2","",2024),plan))
    }

    @Test fun s620RetainsTheSelectedBadgeAndCannotInheritTheOptionalAddressList(){
        val model=MiniChassisExpansion.s620
        val p=plans("Scania",model,2018).single()
        assertTrue(p.permitted(false))
        assertEquals(model,p.truck!!.model)
        assertTrue("DC16 115" in p.requirement)
        assertEquals(listOf(CdpBtBenchProfile.SCANIA_S_ENGINE_18,CdpBtBenchProfile.SCANIA_S_COORDINATOR),
            p.primary.map{(it as MiniDriverStep.Field).profile})
        assertTrue(p.extra.isEmpty())
        assertFalse(MiniScania500Route.offered(p.truck!!))
        for(choice in p.blocks()){
            val one=requireNotNull(p.onlyBlock(choice))
            assertTrue(one.current() && "S620" in one.requirement)
        }
        assertTrue(plans("Scania",model,2017).isEmpty())
        assertTrue(plans("Scania",model,2019).isEmpty())
        assertTrue(MiniConnectionCatalog.lookup("Scania","S Euro 5",2018).isEmpty())
    }

    @Test fun workshopLeadsNeverStartFromTheBadgeOrGuessASecondSpeed(){
        val rows=MiniChassisExpansion.service
        assertEquals(rows.size,rows.distinctBy{Triple(it.make,it.model,it.scope)}.size)
        for(e in rows)for(y in e.years){
            val matching=plans(e.make,e.model,y).filter{it.diagram?.scope==e.scope}
            assertEquals(e.label,e.routes,matching.map{it.diagram!!.route})
            assertTrue(MiniDriverSockets.project(matching).isEmpty())
            for(p in matching){
                assertTrue(p.permitted(true) && !p.permitted(false) && p.extra.isEmpty())
                assertEquals(listOf("*608V00_FE_CA","*608V00_FE_CB"),
                    MiniReadCommands.routes(p.primary.single()).single().commands.takeLast(2))
                assertFalse(p.copy(requirement="").current())
                assertTrue("J1939-73" in p.requirement)
                if(e.routes.size==2)assertFalse(p.copy(primary=matching.single{it!=p}.primary).current())
            }
            assertTrue(MiniDiagnosticSources.forYear(e.make,e.model,y).any{it.scope==e.label})
        }
    }

    @Test fun engineChoiceRequiresTheExactYearAndDocumentedEquipment(){
        for(f in MiniChassisExpansion.engines)for(y in f.years){
            val list=plans(f.make,f.model,y)
            val manual=list.single{it.engineDiagram?.equipment==f.note}
            val d=requireNotNull(manual.engineDiagram)
            assertTrue(manual.permitted(true) && !manual.permitted(false))
            assertTrue(manual.extra.isEmpty() && manual.primary.single()==d.step)
            assertTrue("6H/14L" in manual.requirement && "ISO 15031-5" in manual.requirement)
            val automatic=list.filter{it.socket!=null && it.primary==manual.primary}
            assertEquals(if(MiniChassisExpansion.workshop(d))0 else 1,automatic.size)
            if(automatic.isNotEmpty()){
                assertTrue("715/2007" in f.note && "N1" in f.note)
                assertTrue(automatic.single().permitted(false))
            }
            assertFalse(manual.copy(truck=d.vehicle.forSystem(TruckSystem.BRAKES)).current())
        }
        val mb=plans("Mercedes-Benz","414",2017).single().engineDiagram!!
        assertFalse(mb.profile.acceptsChannel("11-250"))
        assertTrue(mb.profile.acceptsChannel("29-500"))
    }

    @Test fun aPanelInstructionIsNeverACommandOrEvidenceOfAnEmptyList(){
        for((make,key,y) in listOf(Triple("Scania","124",2000),Triple("MAN","F2000",1999),
            Triple("Mercedes-Benz","Actros MP1",1999),Triple("Renault Trucks","E-Tech",2002))){
            assertTrue(MiniPanelRead.entries(make,key,y).isNotEmpty())
            assertTrue(MiniPanelRead.entries(make,key,2026).isEmpty())
            assertTrue(plans(make,key,y).isEmpty())
        }
        assertEquals(2,MiniPanelRead.entries("Scania","124",2000).size)
        assertTrue(MiniPanelRead.entries("Scania","P124X",2000).isEmpty())
    }
}
