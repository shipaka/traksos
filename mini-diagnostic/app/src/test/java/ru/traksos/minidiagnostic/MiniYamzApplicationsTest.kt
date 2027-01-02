package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniYamzApplicationsTest {
    private fun truck(make:String,model:String,year:Int)=requireNotNull(
        MiniSelectedRead.truck(VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private fun choices(make:String,model:String,year:Int) =
        MiniVerifiedNetworkChoice.choices(truck(make,model,year))
    private fun project(lines:List<MiniVerifiedNetworkChoice>) =
        MiniDriverSockets.project(lines.map { MiniDriverPlan.byDiagram(it) })
    private val engine=MiniDriverStep.Engine(MiniObdVehicle.YMZ_AUTO)

    @Test fun existingTruckEvidenceReachesTheSameEngineReaderWithoutSelectingSpeed() {
        val cases=listOf(
            Triple("МАЗ","5550С3-580-000",2021),Triple("МАЗ","6501С5-525-000",2026),
            Triple("МАЗ","5440С5-8520-031",2025),Triple("МАЗ","6312С5-8525-012",2023),
            Triple("МАЗ","4371",2022),Triple("МАЗ","4381С0",2019),
            Triple("ГАЗ","3308",2017),Triple("ГАЗ","3309",2019),
            Triple("ГАЗ","ГАЗон NEXT City",2020),Triple("ГАЗ","ГАЗон NEXT 10",2021),
            Triple("Урал","5557 Next",2021)
        )
        for((make,model,year) in cases) {
            val lines=choices(make,model,year)
            assertEquals(model,2,lines.size)
            assertTrue(model,project(lines.take(1)).isEmpty())
            val p=project(lines).single()
            assertEquals(model,engine,p.primary.single())
            assertTrue(model,p.permitted(false))
            val block=if(make=="ГАЗ" || model=="4371" || model=="4381С0")
                MiniYamzApplications.EDC17 else MiniYamzApplications.EDC7
            assertTrue(model,block in p.requirement)
            assertTrue(model,MiniDiagnosticSources.forYear(make,model,year).any {
                it.url==MiniYamzApplications.MANUAL+"#page=10" && it.kind==MiniDiagnosticSources.Kind.WIRING
            })
        }
    }

    @Test fun sadkoA42DoesNotSelectBoschFromAnEngineFamily(){
        val p=project(choices("ГАЗ","Садко NEXT",2021)).single()
        assertTrue(p.permitted(false) && p.discoversNetwork)
        assertTrue("МД22" in p.requirement && "EDC17" !in p.requirement)
        assertTrue(MiniDiagnosticSources.forYear("ГАЗ","Садко NEXT",2021).any{"МД22" in it.fact})
    }

    @Test fun nextTractorsShareOneReadButKeepTheSixManualChoices() {
        val lines=choices("Урал","44202 Next",2019)
        assertEquals(6,lines.size)
        val p=project(lines).single()
        assertEquals(engine,p.primary.single())
        assertEquals(listOf(p),project(lines.reversed()))
        assertTrue(listOf("53603","53613","53623").all{it in p.requirement})
        assertTrue(p.permitted(false))
    }

    @Test fun theCatalogueDoesNotExtendToAdjacentSuffixesOrDifferentEngines() {
        for((make,model,year) in listOf(
            Triple("МАЗ","6302С5-0005575-060",2024), Triple("МАЗ","6302C5-525-080",2024),
            Triple("МАЗ","6312С3-527-012",2022), Triple("Урал","4320-5911-72",2024),
            Triple("Урал","44202-3511-82",2017), Triple("Урал","5557 Next",2026),
            Triple("МАЗ","5340В2",2023), Triple("МАЗ","5516Х5-481-000",2018),
            Triple("Урал","43203",2017), Triple("ГАЗ","ГАЗон NEXT",2021)
        )){
            val lines=choices(make,model,year)
            assertTrue(model,lines.none { MiniYamzApplications.equipment(it)!=null })
            assertTrue(model,project(lines).none { engine in it.primary })
        }
        val d=choices("Урал","4320-5981-72",2020).first()
        assertNull(MiniYamzApplications.equipment(d.copy(scope="MAZ_DUMP_530")))
        assertNull(MiniYamzApplications.equipment(d.copy(vehicle=d.vehicle.forSystem(TruckSystem.BRAKES))))
        assertNull(MiniYamzApplications.equipment(d.copy(check="")))
    }

    @Test fun factoryColumnsSelectThePrintedEngineInsteadOfGuessingByTheLastDigits() {
        val rows=MiniYamzApplications.uralEntries.associateBy { it.model }
        for((model,engine) in mapOf(
            "4320-5111-73" to "53623-10", "5557-6151-76" to "53603",
            "43206-5111-71" to "53653-10", "4320-0111-75" to "53613-10",
            "55571-1151-70" to "53653-10", "44202-3511-80" to "53623-10",
            "4320-4151-82" to "53613-10", "4320-4551-83" to "53613-10",
            "43206-4151-79" to "53653-10", "532362-70" to "53603-10"
        )) {
            val row=rows.getValue(model)
            assertEquals(model,"ЯМЗ-$engine · "+MiniYamzApplications.EDC7,row.label)
            assertTrue(model,"SCR" in row.check && "Евро-5" in row.check)
        }
        assertFalse("4320-4151-83" in rows)
        assertFalse("43203-1151-75" in rows)
    }

    @Test fun manufacturerSheetsRemainAvailableForEachAddedChassis() {
        val ural=MiniYamzApplications.uralEntries
        assertEquals(123,ural.map{it.model}.distinct().size)
        assertEquals(setOf("URAL_536_EDC7"),ural.map { it.scope }.toSet())
        assertTrue(ural.all { row -> MiniDiagnosticSources.forYear(row.make,row.model,row.years.first)
            .any { it.url.startsWith("https://shop.uralaz.ru/") && row.model in it.fact } })
        val maz=MiniSupplierRoutes.sources.filter { it.make=="МАЗ" && it.url.startsWith("https://yug.maz-rus.com/upload/iblock/") }
        assertEquals(19,maz.map{it.models.single()}.distinct().size)
        assertTrue(maz.all { "#page=" in it.url })
    }
}
