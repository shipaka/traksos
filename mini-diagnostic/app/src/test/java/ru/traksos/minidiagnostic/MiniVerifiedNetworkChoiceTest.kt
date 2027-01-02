package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniVerifiedNetworkChoiceTest {
    private val low = CdpJ1939Route.CAN_6_14_250
    private val high = CdpJ1939Route.CAN_6_14_500
    private val secondary = CdpJ1939Route.CAN_3_11_250
    private fun truck(make:String, model:String, year:Int) = requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private fun choices(make:String, model:String, year:Int) =
        MiniVerifiedNetworkChoice.choices(truck(make,model,year))

    @Test fun allDiagramPlansRequireMasterAndRevalidateTheExactNetwork() {
        val index = MiniVerifiedNetworkChoice.index
        assertEquals(setOf("МАЗ","Урал","ГАЗ","Xcmg","Shacman","International","Freightliner",
            "DAF","Tatra","Caterpillar","Isuzu","Western Star","SITRAK","Avia","Foton",
            "Volvo","Renault Trucks","IVECO","HOWO","FAW","Dongfeng","JAC","Kenworth","Mack","Chenglong","КамАЗ","Mitsubishi Fuso","Sterling","Hino","Mazda","Nissan",
            "Beiben","Daewoo","Dayun","Hyundai","JMC","Maxus","Toyota","Ud",
            "BMC","Dennis Eagle","Ford Trucks","Ginaf","MAN","Mercedes-Benz","Scania","Sollers","Volkswagen","Zil","Валдай"),
            index.keys.map { it.maker }.toSet())
        val validTag = Regex("[A-Z0-9_]{1,64}")
        for ((make,groups) in index) for (group in groups) for ((year,plans) in group.plans) {
            assertTrue(plans.isNotEmpty())
            assertEquals(plans.size,plans.distinctBy { it.modelLabel }.size)
            for (p in plans) {
                val d = requireNotNull(p.diagram)
                assertEquals(make.maker,d.vehicle.make)
                assertEquals(group.group.exactModels.single(),d.vehicle.model)
                assertEquals(year,d.vehicle.year)
                assertFalse(p.permitted(false))
                assertTrue(p.permitted(true))
                assertEquals(listOf(d.step),p.steps(true))
                assertEquals(p.steps(false),p.steps(true))
                assertFalse(MiniProtocolSearch.paired(p))
                assertTrue(p.requirement.contains(d.route.label))
                val events = MiniFieldNetwork.events(p,d.step)
                assertTrue(events.all { validTag.matches(it) })
                assertEquals(1,events.count { it=="J1939_DIAGRAM_CONFIRMED" })
                assertEquals("SELECTED_SAE_LINE_"+d.route.name,events.single { it.startsWith("SELECTED_SAE_LINE_") })
                assertFalse(p.copy(extra=listOf(d.step)).current())
                assertFalse(p.copy(truck=d.vehicle.forSystem(TruckSystem.BRAKES)).current())
                assertFalse(p.copy(diagram=null).current())
            }
        }
        assertTrue(miniDriverIndex.values.flatten().flatMap { it.plans.values.flatten() }.none { it.diagram!=null })
    }

    @Test fun aSecondSpeedOrAnotherTruckInvalidatesTheSelection() {
        val variants = choices("ГАЗ","ГАЗон NEXT 10",2020)
        assertEquals(listOf(low,high),variants.map { it.route })
        val p = MiniDriverPlan.byDiagram(variants.first())
        val other = variants.last().step
        assertFalse(p.copy(primary=listOf(other)).current())
        assertFalse(p.copy(truck=truck("ГАЗ","Садко NEXT",2020)).current())
        assertThrows(IllegalArgumentException::class.java) { MiniFieldNetwork.events(p,other) }
        assertTrue(MiniVerifiedNetworkChoice.choices(variants.first().vehicle.forSystem(TruckSystem.ENGINE)).isEmpty())
        assertTrue(choices("ГАЗ","ГАЗон NEXT City",2019).isEmpty())
        assertTrue(choices("ГАЗ","ГАЗон NEXT City",2021).isEmpty())
        assertEquals(listOf(low,high),choices("ГАЗ","ГАЗон NEXT City",2020)
            .filter { it.scope=="GAZ_CITY_53443" && "C41R33-000010" in it.check }.map { it.route })
        assertTrue(choices("ГАЗ","ГАЗель Бизнес",2011).all { "ISF2.8s3129T" in it.check })
        assertTrue(choices("ГАЗ","ГАЗель Бизнес",2010).isEmpty())
    }

    @Test fun factoryIndexesKeepTheEngineAndTheFullSuffix() {
        val maz = MiniVerifiedNetworkChoice.index.entries.single { it.key.maker=="МАЗ" }.value
        assertEquals(18,maz.count { it.group.title.substringBefore('-') in setOf("5550С3","5550С5","6501С5") })
        assertEquals(16,maz.count { it.plans.values.flatten().any{p->p.diagram?.scope=="MAZ_DUMP_530"} })
        for (m in listOf("5550С5-4580-021","5550С5-4520-021"))
            assertEquals(2,choices("МАЗ",m,2021).count { it.scope=="MAZ_536_EDC7" })
        assertEquals(2,choices("МАЗ","5550С3-521-000",2021).count { "ЯМЗ-53623.10" in it.check })
        assertEquals(2,choices("МАЗ","6501С5-535-000",2021).count { "ЯМЗ-53603.10" in it.check })
        for (m in listOf("5550C3-520-000","5550С3-520-001","6501С5-535","6501С5-523-000","5550С5-520-000"))
            assertTrue(choices("МАЗ",m,2023).isEmpty())
        for (model in listOf("43203","43204","55571")) {
            assertEquals(2,choices("Урал",model,2016).count { "ЯМЗ-53622-10" in it.check })
            assertTrue(choices("Урал",model,2015).isEmpty())
        }
        assertTrue(choices("Урал","3255",2020).isEmpty())
        assertTrue(choices("Урал","5557 Next",2020).isEmpty())
    }

    @Test fun connectorAndGenerationAreIndependentOfSpeed() {
        val pro = choices("International","Prostar",2017)
        assertEquals(setOf(low,high,secondary),pro.map { it.route }.toSet())
        assertEquals("INTL_0508051_CD",pro.single { it.route==low }.scope)
        assertEquals("INTL_0508095_HJ",pro.single { it.route==secondary }.scope)
        assertTrue(choices("International","LT",2019).none { it.route==low })
        assertEquals(setOf("INTL_0508096_CD","INTL_0508096_HJ"),
            choices("International","HX",2019).map { it.scope }.toSet())
        assertTrue(choices("Freightliner","Cascadia",2006).isEmpty())
        assertEquals(listOf(low,high),choices("Freightliner","Cascadia",2016).map { it.route })
        assertTrue(choices("Freightliner","Cascadia",2021).isEmpty())
        assertTrue(choices("Shacman","X6000",2019).isEmpty())
        assertEquals(low,choices("Shacman","X6000",2023).single().route)
        assertTrue("2/10" in choices("Shacman","X6000",2023).single().check)
        assertNull(MiniDriverPlan.forTruck(truck("Shacman","X5000",1990)))
        assertNotNull(MiniDriverPlan.forTruck(truck("Shacman","X5000",2023)))
        assertTrue(choices("Shacman","SX32586V384",2024).isEmpty())
        assertEquals(2,choices("Shacman","SX32586V384",2023).size)
        for (model in listOf("Hanvan G5","Hanvan G7","Hanvan G9"))
            assertEquals(2,choices("Xcmg",model,2023).count { "K54" in it.check && "K76" in it.check })
        assertTrue(choices("Xcmg","Hanvan",2023).isEmpty())
    }
}
