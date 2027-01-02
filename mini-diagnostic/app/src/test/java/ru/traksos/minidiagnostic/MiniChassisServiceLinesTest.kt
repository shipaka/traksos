package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniChassisServiceLinesTest {
    private val low = CdpJ1939Route.CAN_6_14_250
    private val high = CdpJ1939Route.CAN_6_14_500
    private val power = CdpJ1939Route.CAN_11_12_250
    private fun truck(make:String,model:String,year:Int) = requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private fun choices(make:String,model:String,year:Int) =
        MiniVerifiedNetworkChoice.choices(truck(make,model,year))

    @Test fun noNewKeyStartsOutsideTheDocumentCheck() {
        for(make in MiniChassisServiceLines.makes) {
            val groups=MiniVerifiedNetworkChoice.index.entries.single { it.key.maker==make }.value
            for (model in MiniChassisServiceLines.models(make)) {
                val group=groups.single { it.group.title==model }
                for(year in TruckReadChoice.years) {
                    val v=truck(make,model,year)
                    val entries=MiniChassisServiceLines.find(v)
                    val plans=group.plans[year].orEmpty()
                    assertEquals(v.label,entries.sumOf { it.routes.size },plans.size)
                    for(p in plans) {
                        val d=requireNotNull(p.diagram)
                        assertTrue(p.current())
                        assertFalse(p.permitted(false))
                        assertNull(MiniDriverPlan.forTruck(v))
                        assertNull(MiniSelectedSae.offer(v))
                        assertTrue(entries.any { it.scope==d.scope && d.route in it.routes })
                        assertFalse(p.copy(diagram=d.copy(scope="OTHER")).current())
                        assertTrue(MiniChassisServiceLines.find(v.forSystem(TruckSystem.BRAKES)).isEmpty())
                        assertEquals(listOf(d.step),p.steps(true))
                    }
                }
            }
        }
    }

    @Test fun dafRequiresTheRightVicAndDoesNotCarryOverToEuroSix() {
        for(model in listOf("CF65","CF 65","LF 45","LF55")) {
            val opt=choices("DAF",model,2012).single()
            assertEquals(low,opt.route)
            assertTrue("D358L" in opt.label && "3783 H6" in opt.check && "3782 L14" in opt.check)
        }
        assertEquals(2,choices("DAF","CF",2012).size)
        assertEquals(2,choices("DAF","CF",2012).map { it.scope }.distinct().size)
        assertEquals("DAF_A100_D358",choices("DAF","XF105",2008).single().scope)
        assertTrue(choices("DAF","XF 106",2012).isEmpty())
        assertTrue(choices("DAF","XF105",2014).isEmpty())
        assertTrue(choices("Tatra","Phoenix",2015).isEmpty())
        assertEquals(low,choices("Tatra","Phoenix",2012).single().route)
    }

    @Test fun exactEquipmentAndMarket() {
        for(model in listOf("5340","5440","6312","6430","6501")) {
            for ((suffix,engine) in listOf("В7" to "6511","В9" to "651")) {
                val opts=choices("МАЗ",model+suffix,2014)
                assertEquals(listOf(low,high),opts.map { it.route })
                assertTrue(opts.all { it.scope=="MAZ_EDC7_"+engine })
            }
        }
        assertEquals(2,choices("МАЗ","5440С5-8520-002",2021).size)
        assertTrue(choices("МАЗ","5440С5-8520-001",2021).isEmpty())
        assertTrue(choices("МАЗ","5440С9",2021).isEmpty())
        assertTrue(choices("МАЗ","5440B7",2014).isEmpty())
        assertEquals(2,choices("МАЗ","5516Х5-481-000",2017).count { "65853" in it.check && "М240" in it.label })
        for (m in listOf("К5","54901","54902")){
            val variant=choices("КамАЗ",m,2024)
            assertEquals(listOf(low,high),variant.map{it.route})
            assertTrue(variant.all{"М240" in it.check && "X210" in it.check && "Р6 UDS" in it.check})
            assertTrue(choices("КамАЗ",m,2023).isEmpty())
        }
        assertEquals(listOf(power),choices("SITRAK","C7H",2020).map { it.route })
        assertTrue(choices("SITRAK","C7H",2022).isEmpty())
        assertTrue(choices("SITRAK","C7H MAX",2020).isEmpty())
        assertTrue(choices("Foton","Aumark",2017).any { "C10" in it.label && "ISF 3.8" in it.label })
        assertTrue(choices("Foton","Auman",2017).isEmpty())
    }

    @Test fun roundPortsDoNotAssumeTheSameSpeed() {
        for(m in listOf("4700","4800","4900","6900")) {
            assertEquals(low,choices("Western Star",m,2015).single().route)
            assertEquals(high,choices("Western Star",m,2016).single().route)
        }
        assertTrue(choices("Western Star","4700 ENH",2015).isEmpty())
        assertEquals(high,choices("Western Star","4700 ENH",2018).single().route)
        assertTrue(choices("Western Star","X-Series",2019).isEmpty())
        assertEquals(low,choices("Isuzu","H series",2007).single().route)
        assertTrue(choices("Isuzu","F series",2007).isEmpty())
        assertTrue(choices("Isuzu","N series",2008).isEmpty())
        assertTrue(choices("Caterpillar","CT660",2015).single().check.contains("1386"))
        assertTrue(choices("Caterpillar","CT630",2015).isEmpty())
        assertTrue(choices("Avia","D120",2007).single().check.contains("J1708"))
        assertTrue(choices("Avia","A75",2009).isEmpty())
    }

    @Test fun evidenceIsScopedToTheRouteAndTheRespondingSource() {
        fun record(sa:String)=MiniScanBlock(low.name+"/"+sa,"ignored",emptyList(),true,
            activeResult="список пуст",storedResult="список пуст")
        val unrelated=record("0").copy(id=high.name+"/0")
        val noise=listOf(unrelated,record("254"),record("255"),record("0/3"),record("00"),
            record("5").copy(responded=false),record("-1"))
        assertTrue("нет подтверждённых ответов" in MiniChassisServiceLines.answers(low,noise))
        val rows=listOf(record("11").copy(complete=false,storedResult="нет ответа"),record("3").copy(linkOnly=true),
            record("0"),record("23").copy(refused=true))
        val s=MiniChassisServiceLines.answers(low,rows+noise)
        assertTrue("адресов · 4" in s && "SA 0B" in s && "SA 03" in s && "SA 17" in s)
        assertTrue("неполный ответ" in s && "DM2 — нет ответа" in s && "только идентификация" in s)
        assertTrue("отказ в чтении" in s && "SA 00" in s && "SA 05" !in s)
        assertTrue("несколько записей" in MiniChassisServiceLines.answers(low,listOf(record("3"),record("3"))))
    }
}
