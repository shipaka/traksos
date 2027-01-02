package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniDiagnosticPortsTest {
    private fun plans(make:String,model:String,year:Int)=MiniRouteCatalog.models
        .single{it.make==make && it.model==model}.editions.singleOrNull{it.year==year}?.plans.orEmpty()

    @Test fun eachEngineHasAnExactYearCableProfileAndEvidence(){
        for(e in MiniDiagnosticPorts.engines){
            for(y in e.years){
                val choices=plans(e.make,e.model,y)
                val master=choices.single{it.engineDiagram?.profile==e.profile}
                val driver=choices.single{it.socket?.mode==MiniDriverSockets.Mode.ENGINE}
                assertEquals(master.primary,driver.primary)
                assertTrue(driver.permitted(false) && master.permitted(true) && !master.permitted(false))
                assertTrue(e.title in driver.requirement && e.title in master.requirement)
                val cable=MiniProtocolGuide.cable(driver)
                assertTrue(cable,"6 и 14" in cable && "16" in cable)
                assertTrue(driver.extra.isEmpty() && driver.blocks().isEmpty())
                assertTrue(MiniDiagnosticSources.forYear(e.make,e.model,y).map{it.url}.containsAll(listOf(e.modelUrl,e.lineUrl)))
                assertEquals(listOf("*650","*652_9_8","*608 02 01 00","*608 01 03","*608 01 07"),
                    MiniReadCommands.routes(driver.primary.single()).single().commands)
            }
            for(y in listOf(e.years.first-1,e.years.last+1))
                assertTrue(plans(e.make,e.model,y).none{it.engineDiagram?.equipment==e.note})
        }
        fun prompt(m:String)=MiniProtocolGuide.cable(plans("Isuzu",m,2009).single{it.socket!=null})
        for(m in listOf("FRD","FSS")){
            val note=prompt(m)
            assertTrue(note,m+"90" in note && "4HK1" in note && "FU23" in note && "6HK1" !in note)
        }
        assertTrue("FSD34" in prompt("FSD"))
        assertTrue("B-31" in prompt("NLS"))
        assertTrue(plans("Isuzu","FSS",2001).isEmpty())
        assertTrue(plans("Nissan","Navara",2007).isEmpty())
        assertTrue(plans("MAN","H21",2008).isEmpty())
    }

    @Test fun emissionsAreSeparateFromGmChassisAndUnverifiedSockets(){
        for(g in MiniGmReference.rows){
            val rows=plans(g.pick.make,g.pick.model,g.year)
            val p=rows.single{it.socket!=null}
            assertTrue(p.permitted(false) && p.socket?.mode==MiniDriverSockets.Mode.ENGINE)
            assertTrue("2500/2501" in p.requirement && "12/13" in p.requirement)
            assertTrue(rows.all{it.primary==listOf(MiniDriverStep.Engine(MiniObdVehicle.DIAGRAM_500)) && it.extra.isEmpty()})
            assertTrue(MiniGmReference.detail(g).contains("Передача выключена"))
        }
        assertTrue(plans("GMC","Canyon",2017).isEmpty())
        assertTrue(plans("Chevrolet","Silverado 6500HD",2022).isEmpty())
        assertTrue(plans("Toyota","Hilux",2010).isEmpty())
        assertTrue(plans("Toyota","Hiace",2013).isEmpty())
        assertTrue(plans("Toyota","Hiace",2016).all{"2TR-FE" in it.requirement})
        assertTrue(plans("Toyota","Hiace",2017).none{"2TR-FE" in it.requirement})
        assertTrue(plans("Hyundai","HD78",2013).isEmpty())
        val hd=MiniDiagnosticSources.forYear("Hyundai","HD78",2013)
        assertTrue(hd.any{"CFD-ECM/36" in it.fact} && hd.any{"EA9D0332" in it.scope})
        assertTrue(plans("MAN","F2000",1999).isEmpty())
        assertTrue(plans("Scania","124",2002).isEmpty())
    }

    @Test fun lineAndMarketDoNotFollowTheModelName(){
        for(p in MiniDiagnosticPorts.typeOne)for(y in p.years){
            val route=plans(p.make,p.model,y).single{it.socket!=null}
            assertTrue(route.permitted(false))
            val step=route.primary.single() as MiniDriverStep.Network
            assertEquals(CdpJ1939Route.CAN_6_14_250,step.route)
            assertEquals("TYPE1_"+p.code,step.scope)
            assertTrue("C/D" in route.requirement && "F/G" in route.requirement)
            assertFalse(route.copy(primary=listOf(step.copy(route=CdpJ1939Route.CAN_6_14_500))).permitted(true))
        }
        val mack=plans("Mack","Titan",2015).single()
        assertEquals(CdpJ1939Route.CAN_3_11_250,mack.diagram?.route)
        assertTrue(mack.requiresMaster && mack.permitted(true) && !mack.permitted(false))
        for(p in MiniDiagnosticPorts.japan)for(y in p.years){
            val list=plans(p.make,p.model,y)
            assertEquals(p.model,listOf(250,500),list.map{it.diagram?.route?.kbps})
            assertTrue(list.all{it.requiresMaster && !it.permitted(false) && it.permitted(true) &&
                it.extra.isEmpty() && it.diagram?.scope=="JP_HD" && "Япония" in it.requirement})
            assertTrue(MiniDriverSockets.project(list).isEmpty())
            assertFalse(list.first().copy(primary=list.last().primary).current())
        }
    }

    @Test fun scaniaAdapterAndDafManualLineCannotBeSubstituted(){
        for((m,y,badge) in listOf(Triple("450",2018,"R450"),Triple("460",2022,"R460"),Triple("P320B",2018,"DC09 126"))){
            val p=plans("Scania",m,y).single{it.socket!=null}
            val text=MiniProtocolGuide.cable(p)
            assertTrue(text,p.discoversNetwork && badge in text && "9742A" in text && "5→6" in text && "9→14" in text)
            assertFalse(p.copy(requirement="").permitted(true))
        }
        assertTrue(plans("Scania","450",2022).isEmpty())
        assertTrue(plans("Scania","114",2000).isEmpty())
        assertTrue(plans("DAF","CF310",2014).isEmpty())
        val daf=plans("DAF","CF310",2015)
        assertEquals(2,daf.size)
        assertTrue(daf.all{it.requiresMaster && it.diagram?.scope=="DOC_R49" && "PX-7" in it.requirement})
    }

    @Test fun renaultDti8IsOneEngineWithItsOwnIdentityGate(){
        val key=MiniUdsRenault.DTI8
        val plan=MiniUdsAuto.plans.getValue(key)
        val step=plan.primary.single() as MiniDriverStep.Uds
        val source=MiniProfileIndex.rows.single{it.name=="8hdrenault_dti8_1"}
        assertEquals("68_1_500_*",source.pattern)
        assertEquals(source.key,step.target.rx)
        assertEquals("18DA10F2",step.target.tx)
        assertTrue("A14" in plan.requirement && "X43" in plan.requirement)
        assertTrue("DTi 8" in MiniProtocolGuide.cable(plan))
        val rt="Renault Trucks"
        for(m in listOf("D18","320","D Wide","C")){
            val list=plans(rt,m,2018)
            assertSame(plan,list.single{it.udsGroup?.key==key})
            assertEquals(m!="C",list.any{it.udsGroup?.key==MiniUdsRenault.D_ACM})
            assertFalse(list.any{it.udsGroup?.key=="RENAULT_T_EURO_VI"})
        }
        for(m in listOf("D210","D","T","Midlum","Premium","K"))assertFalse(MiniAddressApplications.matches(key,m,2017))
        assertFalse(MiniAddressApplications.matches(key,"320",2019))
        val t=MiniUdsAuto.plans.getValue("RENAULT_T_EURO_VI")
        assertFalse(plan.copy(primary=listOf(t.primary.first())).current())
        val sent=mutableListOf<String>()
        val result=MiniUdsSession.request(plan,step).run({cmd,_->
            sent.add(cmd)
            when(cmd){
                "*203" -> "*0 2340"
                "*20A" -> "*CDP+"
                "*200" -> "*123456"
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                step.target.opening -> "*255"
                "*607" -> "*1"
                else -> throw AssertionError(cmd)
            }
        },{})
        assertFalse(result.blocks.single().listRead)
        assertFalse("*608_19_02_FF" in sent)
        assertEquals(listOf("*607","*203"),sent.takeLast(2))
    }
}
