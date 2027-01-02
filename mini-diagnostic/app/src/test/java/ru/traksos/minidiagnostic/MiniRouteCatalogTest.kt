package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRouteCatalogTest {
    private val rows get()=MiniRouteCatalog.models
    private fun model(make:String,name:String)=rows.single{it.make==make && it.model==name}
    private fun edition(make:String,name:String,year:Int)=model(make,name).editions.single{it.year==year}

    @Test fun noTruckDisappearsAndSelectionIsExact() {
        val keys=rows.map{it.pick}
        assertEquals(keys.size,keys.distinct().size)
        assertTrue(keys.containsAll(MiniTruckPick.picker))
        assertTrue(rows.any{it.active.isEmpty()})
        assertTrue(rows.all{it.editions.isNotEmpty()})
        assertEquals(rows.count{it.active.isNotEmpty()},MiniRouteCatalog.filter("",true).size)
        for(row in rows){
            assertEquals(row.editions.size,row.editions.distinctBy{it.year}.size)
            for(e in row.active)for(p in e.plans){
                if(p.udsGroup!=null || p.isManK3){
                    val v=MiniGarageVehicle("catalog",row.make,row.model,"",e.year)
                    assertTrue(MiniProtocolGuide.matches(v,p))
                    assertTrue(MiniProtocolGuide.additional(row.make,"").any{it===p})
                    assertTrue(p.permitted(false))
                    assertTrue(p.primary.all{MiniReadCommands.routes(it).isNotEmpty()})
                }else{
                    val v=requireNotNull(p.truck)
                    assertEquals(row.make,v.make)
                    assertEquals(row.model,v.model)
                    assertEquals(e.year,v.year)
                }
                assertTrue(p.title,p.current())
                if(p.requiresMaster) assertFalse(p.permitted(false))
                assertTrue(p.title,MiniRouteCatalog.explain(p).isNotBlank())
            }
        }
        assertTrue(MiniRouteCatalog.filter("Вольво FH12",true).any{it.model=="FH12"})
        assertTrue(MiniRouteCatalog.filter("*65B_6E_250",false).isEmpty())
    }

    @Test fun masterRoutesAreSingleLineAndDoNotInheritAnotherYear() {
        val docs=rows.flatMap{it.active}.flatMap{it.plans}.filter{
            it.diagram?.scope?.let{s->s.startsWith("DOC_") || s==MiniServiceNetwork.scope}==true}
        assertTrue(docs.isNotEmpty())
        for(p in docs) {
            assertTrue(p.requiresMaster && p.extra.isEmpty())
            val step=p.primary.single() as MiniDriverStep.Network
            val v=requireNotNull(p.truck)
            assertEquals("6/14",step.route.pins)
            assertNull(MiniDriverPlan.forTruck(v))
            val events=MiniFieldNetwork.events(p,step)
            assertTrue(events.contains("J1939_DIAGRAM_CONFIRMED"))
            assertTrue(events.contains("SELECTED_SAE_LINE_"+step.route.name))
            assertTrue(MiniVerifiedNetworkChoice.documented(v.forSystem(TruckSystem.BRAKES)).isEmpty())
            if(step.scope.startsWith("DOC_")){
                val row=requireNotNull(MiniServiceEvidence.find(v))
                assertTrue(step.route in row.family.lines)
                assertTrue(row.sources.isNotEmpty())
            }
        }
        val example=docs.first()
        val invalid=example.copy(primary=listOf(MiniDriverStep.Network(CdpJ1939Route.CAN_11_12_250,"UNKNOWN")))
        assertFalse(invalid.current())
        assertFalse(invalid.permitted(true))
        assertThrows(IllegalArgumentException::class.java){
            MiniFieldNetwork.events(invalid,invalid.primary.single() as MiniDriverStep.Network)
        }
    }

    @Test fun practicalExamplesHaveDifferentCapabilities(){
        val fh=edition("Volvo","FH12",2005)
        assertTrue(MiniVolvoRead.routes(requireNotNull(fh.volvo)).all{it.legacy()})
        assertNull(model("Volvo","FH12").editions.singleOrNull{it.year==2004}?.volvo)
        assertTrue(edition("Isuzu","N series",2016).plans.any{it.isTk4})
        val scania=edition("Scania","G",2011).plans.first{MiniDriverStep.Scania in it.primary}
        assertNotNull(scania.scaniaSeven())
        assertNotNull(scania.eight())
        val sae=edition("Scania","G",2011).plans.single{it.diagram?.scope=="SCANIA_PGR"}
        assertTrue(sae.requiresMaster && sae.current() && sae.extra.isEmpty())
        assertFalse(sae.permitted(false))
        assertTrue(MiniFieldNetwork.events(sae,sae.primary.single() as MiniDriverStep.Network)
            .contains("SELECTED_SAE_SCANIA_PGR"))
        assertEquals(57,MiniGmReference.rows.sumOf{it.keys.size})
        MiniGmReference.rows.forEach{
            assertTrue(MiniGmReference.detail(it).contains("Передача выключена"))
            assertTrue(edition(it.pick.make,it.pick.model,it.year).plans.none{p->p.diagram?.route?.pins=="12/13"})
        }
        assertTrue(MiniRouteCatalog.explain(scania).contains("*608_17_FF_FF"))
        assertTrue(MiniLegacySockets.forMake("Volvo").any{it.mapping.contains("2→1")})
        assertTrue(MiniLegacySockets.rows.all{it.source.startsWith("http")})
        assertTrue(MiniReadCommands.routes(MiniDriverStep.Trailer(true)).isEmpty())
    }

    @Test fun lateGenerationsCannotUseOlderServiceLeadWindows(){
        for((make,name,year) in listOf(Triple("IVECO","S-Way",2008),Triple("IVECO","T-Way",2019),
            Triple("Mercedes-Benz","Actros L",2012),Triple("Volvo","FMX",2007),
            Triple("Volvo","FM12",2025),Triple("SITRAK","C9H",2015))){
            val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(name)),name,year,null))
            assertNull(MiniServiceNetwork.offer(v))
            assertTrue(MiniVerifiedNetworkChoice.documented(v).isEmpty())
        }
    }

    @Test fun coverageBreakdown(){
        val active=rows.flatMap{it.active}
        val plans=active.flatMap{it.plans}
        val original=MiniTruckPick.picker.toSet()
        fun show(label:String,set:List<MiniRouteCatalog.Model>){
            val on=set.filter{it.active.isNotEmpty()}
            val auto=on.filter{it.automatic}
            val onlyNew=on.filter{r->r.active.all{e->e.volvo==null && e.plans.all{p->p.diagram?.let{
                it.scope.startsWith("DOC_") || it.scope==MiniServiceNetwork.scope}==true}}}
            val commands=on.filter{r->r.active.any{e->e.volvo!=null || e.plans.any{p->p.primary.any{MiniReadCommands.routes(it).isNotEmpty()}}}}
            println("ROUTES $label total=${set.size} makes=${set.map{it.make}.distinct().size} enabled=${on.size} auto=${auto.size} masterOnly=${on.size-auto.size} grey=${set.size-on.size} newOnly=${onlyNew.size} dtcCandidate=${commands.size} makesWithAction=${on.map{it.make}.distinct().size}")
        }
        show("all",rows)
        show("raw",rows.filter{it.pick in original})
        println("ROUTES modelYears=${active.size} plans=${plans.size} volvo=${active.count{it.volvo!=null}} alternatives=${active.count{it.plans.size>1}}")
        println("ROUTES docs="+plans.mapNotNull{it.diagram?.scope}.filter{it.startsWith("DOC_") || it==MiniServiceNetwork.scope}.groupingBy{it}.eachCount())
        for(brand in listOf("Scania","Volvo","Renault Trucks","Isuzu","Mercedes-Benz","MAN","DAF","IVECO","КамАЗ","МАЗ","Shacman","Hino"))show(brand,rows.filter{it.make==brand})
    }
}
