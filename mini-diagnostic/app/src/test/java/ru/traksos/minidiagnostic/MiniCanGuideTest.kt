package ru.traksos.minidiagnostic

import java.io.File
import org.junit.Assert.*
import org.junit.Test
import ru.traksos.minidiagnostic.MiniCanGuide.Section.*

class MiniCanGuideTest {
    private val rows=listOf("","app/","mini-diagnostic/app/").map{File(it+"src/main/assets/mini-can-guide.tsv")}
        .first{it.isFile}.useLines{MiniCanGuide.parse(it)}
    private fun find(make:String,model:String,year:Int)=MiniCanGuide.group(rows,make,model,year)

    @Test fun connectorEvidenceIsScoped(){
        for(model in listOf("CF","XF","LF","CF65")){
            val r=find("DAF",model,2009)[UNDATED]!!.single{it.years=="ред. 2009" && it.point=="HD-OBD A100"}
            assertEquals("6/14",r.pair)
            assertEquals("—",r.speed)
            assertTrue(r.note.contains("4/5") && r.note.contains("16 —"))
        }
        val bc=find("IVECO","Stralis",2007)[UNDATED]!!.filter{it.variant.startsWith("BC2")}
        assertEquals(setOf("BC2 · ECB","BC2 · VDB"),bc.map{it.variant}.toSet())
        assertTrue(bc.all{it.pair=="—" && it.speed=="—"})
        for((make,model,year) in listOf(Triple("Volvo","VNL",2012),Triple("Volvo","VNM",2012),
            Triple("Mack","Granite",2017),Triple("Mack","Titan",2017))){
            val r=find(make,model,year)[YEAR]!!.single{it.note.contains("J — плюс зажигания")}
            assertEquals("C/D",r.pair)
            assertEquals("250",r.speed)
            assertFalse(find(make,model,year+1)[YEAR].orEmpty().contains(r))
        }
    }

    @Test fun shacmanConnectorNamesAreNotInterchangeable(){
        for(model in listOf("M3000","H3000","L3000")){
            val row=find("Shacman",model,2023)[UNDATED]!!.single{it.point.contains("X205")}
            assertTrue(row.disputed)
            assertFalse(row.diagnostic)
            assertEquals("—",row.speed)
            assertEquals(if(model=="M3000")"6/14" else "—",row.pair)
        }
        val cummins=find("Shacman","SX33186W366C",2023)[UNDATED]!!.single()
        assertTrue(cummins.variant.contains("Cummins"))
        assertEquals("—",cummins.pair)
    }

    @Test fun bundledSourcesAndDates(){
        assertEquals(418,rows.size)
        assertEquals(49,rows.map{it.make}.distinct().size)
        for(r in rows){
            assertTrue(r.sources.startsWith("https://"))
            if(r.start!=null && r.end!=null)assertTrue(r.start<=r.end)
        }
    }

    @Test fun noBorrowingAcrossYearsOrConnections(){
        assertTrue(find("IVECO","Daily",2013)[CHECK].orEmpty().any{it.pair=="6/14"})
        assertTrue(find("IVECO","Daily",2016)[YEAR].orEmpty().any{it.speed=="500"})
        assertEquals("—",find("IVECO","Daily",2017)[YEAR]!!.single().speed)
        assertFalse(find("IVECO","Daily",2020)[YEAR]!!.any{it.pair=="6/14" && it.speed=="500"})
        assertEquals(setOf("250","500"),find("Volvo","FH",2019)[YEAR]!!.map{it.speed}.filter{it!="—"}.toSet())
        for(year in 2013..2024)assertEquals("3/11",find("Volvo","VN",year)[YEAR]!!.single().pair)
    }

    @Test fun noImplicitModelOrEditionMatches(){
        assertEquals("6/14",find("Tatra","Phoenix",2012)[UNDATED]!!.single{it.diagnostic}.pair)
        assertNull(find("Tatra","Phoenix",2012)[YEAR])
        assertEquals(setOf(OTHER_MODEL),find("Dongfeng","KX",2020).keys)
        assertEquals("—",find("Dongfeng","GX",2020)[UNDATED]!!.single().speed)
        for(m in listOf("2500","3500")){
            assertTrue(find("Ram",m,2019)[YEAR]!!.single().point.contains("VSIM"))
            assertNull(find("Ram",m,2020)[YEAR])
        }
        assertEquals("Actros IV",find("Mercedes-Benz","Actros 4",2019)[YEAR]!!.single().model)
        assertEquals("Actros V",find("Mercedes-Benz","Actros 5",2019)[YEAR]!!.single().model)
        assertEquals("F-Series",find("Isuzu","F series",2022)[YEAR]!!.single().model)
        assertTrue(find("unknown","VN",2021).isEmpty())
    }

    @Test fun exactDatesSplitFmsWithoutInferringBusSpeed(){
        for(model in listOf("P","R")){
            val change=find("Scania",model,2009)[CHANGE]!!
            assertEquals(2,change.size)
            assertTrue(change.all{!it.diagnostic && it.speed=="—" && it.standardSpeed=="250"})
            assertTrue(find("Scania",model,2008)[YEAR]!!.single{it.kind=="FMS"}.years.endsWith("28.01.2009"))
            assertTrue(find("Scania",model,2010)[YEAR]!!.single{it.kind=="FMS"}.years.startsWith("29.01.2009"))
        }
    }

    @Test fun engineIndicesAreSeparateFromTheBaseModel(){
        val series=find("МАЗ","5440",2015)
        assertNull(series[YEAR])
        assertEquals(4,series[SERIES]!!.size)
        assertTrue(series[SERIES]!!.all{it.diagnostic && it.speed=="—" && it.pair=="6/14"})
        assertTrue(find("МАЗ","5440В5",2015)[UNDATED]!!.single().title.contains("228 кВт"))
        assertEquals(setOf("250"),find("Kenworth","T680",2016)[YEAR]!!.map{it.speed}.toSet())
        assertEquals(setOf("C/D","F/G"),find("Kenworth","T680",2017)[YEAR]!!.map{it.pair}.toSet())
        assertEquals(120,rows.count{it.diagnostic})
    }

    @Test fun verifyAllDocumentedMiniGroupsAgainstTheActualSelector(){
        val mini=rows.filter{it.kind=="Mini"}
        assertEquals(14,mini.size)
        for(r in mini){
            val make=TruckCatalog.candidates.single{it.maker==r.make}
            for(year in requireNotNull(r.start)..requireNotNull(r.end)){
                val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,make,r.model,year,null))
                val offer=requireNotNull(MiniDocumentedRoute.offer(v))
                assertEquals(CdpJ1939Route.CAN_3_11_250,offer.line)
                assertEquals("3/11",r.pair)
                assertEquals("250",r.speed)
                assertTrue(offer.variant.contains(if("VECU5" in r.variant)"VECU5" else "VECU4"))
                assertTrue(MiniReadModels.routes(v).isEmpty())
            }
        }
    }

    @Test fun everyAdditionalChoiceHasEvidenceButDoesNotAuthorizeTransmission(){
        for(group in TruckCatalog.guideModels){
            val make=TruckCatalog.candidates.single{it.maker==group.maker}
            for(model in group.families){
                val row=rows.first{it.make==group.maker && it.model==model && it.scope=="model"}
                val year=row.start ?: row.end ?: 2020
                val v=requireNotNull(MiniSelectedRead.truck(VehicleKind.TRUCK,make,model,year,null))
                assertNull(MiniDocumentedRoute.offer(v))
                assertTrue(MiniReadModels.routes(v).isEmpty())
                assertTrue(MiniAutoRead.resolve(v,null,emptyList()) is MiniAutoRead.Blocked)
            }
        }
    }

    @Test fun allIndividualTruckRecordsResolveInTheActualMenu(){
        val seriesOnly=setOf("100 Series","200–500 Series","5500i–9900i","7300–9900")
        val individual=rows.filter{it.scope=="model" && it.model !in seriesOnly}
        assertEquals(297,individual.size)
        for(r in individual){
            val models=TruckCatalog.candidates.single{it.maker==r.make}.families
            val year=r.start ?: r.end ?: 2020
            assertTrue(r.make+" "+r.model,models.any{model->
                MiniCanGuide.group(listOf(r),r.make,model,year).keys.single() in
                    setOf(YEAR,UNDATED,CHECK,CHANGE)
            })
        }
    }

    @Test fun dualNetworksAndAmbiguousSpeedsStaySeparate(){
        val lt=find("International","LT",2020)[UNDATED]!!.filter{it.diagnostic}
        assertEquals(mapOf("C/D" to "500","H/J" to "250"),lt.associate{it.pair to it.speed})
        assertTrue(lt.all{it.variant.contains("0508097")})
        val j7=find("FAW","J7",2023)[CHECK]!!
        assertEquals(setOf("3/11","6/14"),j7.map{it.pair}.toSet())
        assertTrue(j7.all{it.speed=="—"})
        assertTrue(find("Volvo","VNL",2021)[YEAR].orEmpty().none{it.kind=="Mini"})
    }
}
