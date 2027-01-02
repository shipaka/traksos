package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniVolvoBatchTest {
    @Test fun batchIsLimitedToListedLegacyTargetsAndOneMatchingCable(){
        val plans=MiniVolvoBatch.plans
        val expected=mapOf(("FH12" to 2005) to 22,("FM12" to 1998) to 9,("FM12" to 1999) to 1,
            ("FE" to 2006) to 13,("FE" to 2007) to 13,
            ("FM9" to 2002) to 13,("FM12" to 2002) to 13,("FH12" to 2002) to 13,
            ("FH" to 2007) to 23,("FM" to 2007) to 23,("FH" to 2008) to 23,("FM" to 2008) to 23,
            ("FH" to 2009) to 23,("FM" to 2009) to 23,("FH" to 2010) to 22,("FM" to 2010) to 22,
            ("FH" to 2013) to 22,("FM" to 2013) to 22).toMutableMap()
        for(model in listOf("FM12","FH12","NH12"))expected[model to 2000]=1
        for(model in listOf("FM9","FM12","FH16","NH12"))expected[model to 2005]=13
        expected["330" to 2010]=22
        expected["NH" to 2000]=1
        expected["NH" to 2005]=13
        for(model in listOf("FL6","FL608","FL611","FL612","FL614","FL616"))expected[model to 2000]=1
        for(model in listOf("FM7","FM10"))for(year in 1998..2001)expected[model to year]=1
        for(model in listOf("FM62R","FM64R","FM64","8X4"))for(year in listOf(2007,2009))expected[model to year]=23
        expected["FM104" to 2009]=23
        for(model in listOf("FH13","FH16","FM13","FM11","FM9")){
            for(year in listOf(2007,2008,2009,2010,2013)){
                if(model=="FM11" && year==2007 || model=="FM9" && year>=2010)continue
                expected[model to year]=if(year<2010)23 else 22
            }
        }
        assertEquals(expected.size,plans.size)
        val picker=MiniTruckPicker.candidates.single{it.maker=="Volvo"}
        val groups=MiniDriverSockets.index.entries.single{it.key.maker=="Volvo"}.value
        for((key,count) in expected){
            val (model,year)=key
            assertTrue(model in picker.families)
            val visible=MiniDriverRanges.visible(groups,"$model $year")
            assertTrue("$model $year",visible.any{row->year in row.years && row.plans.any{p->
                p.truck?.model==model && p.socket?.mode==MiniDriverSockets.Mode.LEGACY &&
                    p.primary.size==count && p.permitted(false)
            }})
        }
        assertEquals(expected,plans.associate{p->
            val v=requireNotNull(p.truck)
            (v.model to v.year) to p.primary.size
        })
        for(p in plans){
            val v=requireNotNull(p.truck)
            assertFalse(p.permitted(false))
            assertTrue(p.permitted(true))
            if(p.primary.size>1)assertFalse(p.copy(primary=p.primary.reversed()).current())
            assertFalse(p.copy(primary=p.primary.dropLast(1)).current())
            assertTrue(p.extra.isEmpty())
            val mids=p.primary.map{Routes15.get((it as MiniDriverStep.Volvo).key).mid}
            assertEquals(MiniVolvoRead.listed(v),mids.toSet())
            assertEquals(mids.size,mids.distinct().size)
            assertTrue(MiniVolvoRead.wiring(v) in p.requirement)
            assertTrue(p in MiniRouteCatalog.models.single{it.make==v.make && it.model==v.model}
                .active.single{it.year==v.year}.plans)
            println("VOLVO_BATCH "+p.title+" "+p.primary.size)
            for(step in p.primary){
                val req=MiniVolvoBatch.request(p,step as MiniDriverStep.Volvo)
                assertFalse(req.direct || req.detail || req.d4)
                assertTrue(req.route.legacy() && req.route.mid in MiniVolvoRead.listed(v))
                val commands=MiniReadCommands.routes(step).single().commands
                assertEquals(req.route.open,commands.first())
                assertEquals(listOf("*608_00_C2","*607","*203"),commands.takeLast(3))
                assertTrue(req.matches(req.events(),req.label))
            }
        }
    }

    @Test fun brazilD12cUsesOnlyEngineOnTheEarlierDcHarness(){
        for(model in listOf("FM12","FH12","NH12")){
            val edition=MiniRouteCatalog.models.single{it.make=="Volvo" && it.model==model}
                .active.single{it.year==2000}
            val plan=edition.plans.single{it.socket?.mode==MiniDriverSockets.Mode.LEGACY}
            val v=requireNotNull(plan.truck)
            assertTrue("TSP135717" in plan.requirement && "DC2" in plan.requirement && "DC3" in plan.requirement)
            assertEquals(listOf(MiniDriverStep.Volvo("J80")),plan.primary)
            assertEquals(listOf(128),MiniVolvoRead.routes(v).map{it.mid})
            assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(v,"J82")}
            assertTrue(MiniVolvoBatch.steps(v.copy(year=2001)).isEmpty())
        }
    }

    @Test fun tsp175664SupportsTheThirteenXaRolesOnTheExactVersionOnly(){
        for(model in listOf("FM9","FM12","FH12")){
            val edition=MiniRouteCatalog.models.single{it.make=="Volvo" && it.model==model}
                .active.single{it.year==2002}
            val driver=edition.plans.single{it.socket?.mode==MiniDriverSockets.Mode.LEGACY}
            assertTrue(driver.permitted(false))
            assertTrue("TSP175664" in driver.requirement && "X01" in driver.requirement)
            val truck=requireNotNull(edition.volvo)
            val keys=setOf("J80","J82","J88","J8C","J90","J92","J96","JA3","JCB","JD6","JD8","JE8","JF9")
            assertEquals(keys,MiniVolvoRead.routes(truck).map{it.key}.toSet())
            assertEquals(keys,driver.primary.map{(it as MiniDriverStep.Volvo).key}.toSet())
            for(y in listOf(2001,2003))assertTrue(MiniVolvoRead.routes(truck.copy(year=y)).isEmpty())
            assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(truck,"JDE")}
            val choice=driver.blocks().single{it.step==MiniDriverStep.Volvo("J82")}
            val gear=requireNotNull(driver.onlyBlock(choice))
            assertEquals(driver.requirement,gear.requirement)
            assertEquals("*66F_82",MiniVolvoBatch.request(gear,MiniDriverStep.Volvo("J82")).route.open)
            assertThrows(IllegalArgumentException::class.java){
                MiniVolvoBatch.request(gear,MiniDriverStep.Volvo("J80"))
            }
        }
    }

    @Test fun september2005UsesOnlyXaAndSeparatesFh12(){
        val fh=MiniVolvoBatch.plans.single{it.truck?.model=="FH12" && it.truck?.year==2005}
        assertTrue("A13" in fh.requirement)
        assertEquals("*66F_82",MiniVolvoBatch.request(fh,MiniDriverStep.Volvo("J82")).route.open)
        for((model,engine) in mapOf("FM9" to "D9A","FM12" to "D12D","FH16" to "D16C","NH12" to "D12D")){
            val edition=MiniRouteCatalog.models.single{it.make=="Volvo" && it.model==model}
                .active.single{it.year==2005}
            val truck=requireNotNull(edition.volvo)
            val driver=edition.plans.single{it.socket?.mode==MiniDriverSockets.Mode.LEGACY}
            assertTrue(driver.permitted(false))
            for(marker in listOf("20 037631","X01","2/3",engine))assertTrue(marker in driver.requirement)
            assertEquals(model!="NH12","A610059" in driver.requirement)
            assertEquals(setOf(128,130,136,140,144,146,150,163,203,214,216,232,249),MiniVolvoRead.listed(truck))
            for(key in listOf("J8E","JDE","A10","B10"))assertThrows(IllegalArgumentException::class.java){
                MiniVolvoRead.Request(truck,key)
            }
            for(other in listOf(truck.copy(year=2004),truck.copy(year=2006),truck.copy(model="Nh"),
                truck.copy(model="FM10"),truck.copy(model="FH4")))assertTrue(MiniVolvoBatch.steps(other).isEmpty())
        }
    }

    @Test fun engineLabelsRequireTheMatchingChassisEdition(){
        val cases=listOf(Triple("FM9",2008,"D9B"),Triple("FM11",2008,"D11B"),Triple("FH16",2010,"D16G"),
            Triple("FM13",2013,"D13C"),Triple("FH13",2007,"D13A"))
        for((model,year,engine) in cases){
            val edition=MiniRouteCatalog.models.single{it.make=="Volvo" && it.model==model}
                .active.single{it.year==year}
            val truck=requireNotNull(edition.volvo)
            val driver=edition.plans.single{it.socket?.mode==MiniDriverSockets.Mode.LEGACY}
            assertTrue(driver.permitted(false))
            assertTrue(engine in driver.requirement && "X01" in driver.requirement)
            assertTrue(MiniVolvoBatch.steps(truck.copy(year=2011)).isEmpty())
            assertTrue(MiniVolvoBatch.steps(truck.copy(year=2019)).isEmpty())
            assertTrue(MiniVolvoBatch.steps(truck.copy(model="FH16 Aero")).isEmpty())
            assertFalse(MiniFh4Read.offered(truck))
        }
        assertFalse(MiniVolvoRead.offered("Volvo","FM11",2007))
        assertFalse(MiniVolvoRead.offered("Volvo","FM9",2010))
    }

    @Test fun version2UsesOnlyProfiledMidsOnTheMatchingDriverCable(){
        for(model in listOf("FH","FM"))for((year,source) in mapOf(2007 to "fh7",2008 to "fh8")){
            val edition=MiniRouteCatalog.models.single{it.make=="Volvo" && it.model==model}
                .active.single{it.year==year}
            val truck=requireNotNull(edition.volvo)
            val driver=edition.plans.single{it.socket?.mode==MiniDriverSockets.Mode.LEGACY}
            assertTrue(driver.permitted(false))
            assertTrue("X01" in driver.requirement && "2/3" in driver.requirement)
            assertTrue((if(year==2007)"20177893" else "20160445") in driver.requirement)
            val indexed=MiniJ1587Index.blocks.filter{it.key==source}.map{it.mid}.toSet()
            val routes=MiniVolvoRead.routes(truck)
            assertEquals(indexed-setOf(204,206,238,248),routes.map{it.mid}.toSet())
            assertTrue(routes.all{it.legacy() && it.profiles.isNotBlank()})
            assertEquals(routes.map{it.key}.toSet(),driver.primary.map{
                MiniVolvoBatch.request(driver,it as MiniDriverStep.Volvo).key
            }.toSet())
            for(key in listOf("JCC","JCE","JEE","JF8","JFA","JE9","A10")){
                assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(truck,key)}
            }
            for(other in listOf(truck.copy(year=2006),truck.copy(year=2011),truck.copy(model="FH4"))){
                assertTrue(MiniVolvoRead.routes(other).isEmpty())
                assertTrue(MiniVolvoBatch.steps(other).isEmpty())
            }
        }
    }

    @Test fun xa2009ExcludesConflictingChassisAnd2010ChangesTheAddressList(){
        for((model,doc) in mapOf("FH" to "88956883","FM" to "88956890")){
            val editions=MiniRouteCatalog.models.single{it.make=="Volvo" && it.model==model}.active
            fun driver(year:Int)=editions.single{it.year==year}.plans.single{it.socket?.mode==MiniDriverSockets.Mode.LEGACY}
            val early=driver(2009)
            val later=driver(2010)
            assertTrue(early.permitted(false) && later.permitted(false))
            for(marker in listOf("20186030","A689836","D131669","E750419","CKD887300","B и W не применять"))
                assertTrue(marker,marker in early.requirement)
            for(marker in listOf(doc,"A698436","B564590","CKD891518","W100620","W754005"))
                assertTrue(marker,marker in later.requirement)
            val link=MiniDriverStep.Volvo("J8E")
            assertEquals(later.primary,early.primary-link)
            assertEquals(142,MiniVolvoBatch.request(early,link).route.mid)
            assertThrows(IllegalArgumentException::class.java){MiniVolvoBatch.request(later,link)}
            assertFalse(early.copy(truck=later.truck).current())
        }
    }

    @Test fun pc04UsesItsOwnChassisAndDoesNotInheritVolvoLinkOrScr(){
        for((model,doc,a,b) in listOf(listOf("FH","89061969","A749973","B664026"),
            listOf("FM","89062069","A749974","B664039"))){
            val edition=MiniRouteCatalog.models.single{it.make=="Volvo" && it.model==model}
                .active.single{it.year==2013}
            val driver=edition.plans.single{it.socket?.mode==MiniDriverSockets.Mode.LEGACY}
            val truck=requireNotNull(edition.volvo)
            assertTrue(driver.permitted(false))
            for(marker in listOf("PC04",doc,a,b,"X01","2/3","16-контактного"))
                assertTrue(marker,marker in driver.requirement)
            val indexed=setOf(140,206,231,136,130,222,128,232,150,144,163,238,216,214,220,
                146,249,184,248,166,179,223,141,203,219,204)
            val mids=driver.primary.map{MiniVolvoBatch.request(driver,it as MiniDriverStep.Volvo).route.mid}
            assertEquals(indexed-setOf(204,206,238,248),mids.toSet())
            assertEquals(mids.toSet(),MiniVolvoRead.routes(truck).map{it.mid}.toSet())
            for(key in listOf("J8E","JE9","JCC","JEE","A10"))
                assertThrows(IllegalArgumentException::class.java){MiniVolvoRead.Request(truck,key)}
            for(other in listOf(truck.copy(year=2012),truck.copy(year=2014),truck.copy(model=model+"4")))
                assertTrue(MiniVolvoBatch.steps(other).isEmpty())
        }
    }

    @Test fun eachReadChecksIdentityAndIdleEvenAfterTimeout(){
        for(p in MiniVolvoBatch.plans)for(step in p.primary.filterIsInstance<MiniDriverStep.Volvo>()){
            val req=MiniVolvoBatch.request(p,step)
            val sent=mutableListOf<String>()
            fun run(change:String="",replacement:String=""):MiniBenchResult {
                sent.clear()
                return MiniVolvoRead.run(req,emptyMap(),{cmd,_->
                    sent+=cmd
                    if(cmd==change)replacement else when(cmd){
                        "*203" -> if(sent.dropLast(1).lastOrNull()=="*608_00_F3")"*1 2300" else "*0 2282"
                        "*20A" -> "*CDP+"
                        "*200" -> "*123456"
                        "*201" -> "*3201"
                        "*60b" -> "*128"
                        "*60bc" -> "*121"
                        req.route.open,"*607" -> "*1"
                        "*605T215" -> "*215"
                        "*605R03" -> "*3"
                        "*608_00_F3" -> "*243 6 "+req.route.mid+" 86 79 76 86 79"
                        "*608_00_C2" -> "*194 3 45 163 1"
                        else -> error(cmd)
                    }
                },{},{})
            }
            val success=run()
            assertTrue(success.message,success.blocks.single().complete)
            assertTrue(MiniDriverPlan.canContinue(success))
            val other=if(req.route.mid==130)128 else 130
            assertFalse(run("*608_00_F3","*243 6 $other 86 79 76 86 79").blocks.single().complete)
            assertFalse("*608_00_C2" in sent)
            assertTrue(MiniDriverPlan.canContinue(run("*608_00_F3","*255")))
            assertFalse("*608_00_C2" in sent)
            assertEquals(listOf("*607","*203"),sent.takeLast(2))
            assertFalse(MiniDriverPlan.canContinue(run(req.route.open,"*Wrong cable!")))
            assertFalse("*608_00_F3" in sent)
            assertFalse(MiniDriverPlan.canContinue(run("*607","*255")))
        }
    }
}
