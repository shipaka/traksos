package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAddressApplicationsTest {
    private fun addressed(make:String,model:String,year:Int):List<MiniDriverPlan> =
        MiniRouteCatalog.models.single{it.make==make && it.model==model}.editions
            .single{it.year==year}.visiblePlans(false).filter{MiniAddressApplications.key(it)!=null}

    private val mb="Mercedes-Benz"
    private val rt="Renault Trucks"

    @Test fun noAddressIsBuiltFromFreeTextOrBorrowedFromTheOtherGeneration(){
        fun keys(y:Int)=addressed(mb,"1840",y).map{it.udsGroup!!.key}.toSet()
        assertTrue(keys(2011).isEmpty())
        assertEquals(setOf("MB_60","MB_63","MB_64"),keys(2018))
        assertEquals(setOf("MB_60","MB_61","MB_63","MB_64","MB_65"),keys(2019))
        assertEquals(setOf("MB_61","MB_65"),keys(2022))
        assertTrue(keys(2025).isEmpty())
        for(text in listOf("1840.3","1840Foo","*668 1840","1844LS","eActros","963-0-A-1")){
            assertTrue(text,MiniProtocolGuide.additional(mb,text).isEmpty())
        }
        assertTrue(MiniProtocolGuide.additional("Volvo","1840").isEmpty())
        val plans=MiniProtocolGuide.additional(mb,"1840")
        assertEquals(5,plans.size)
        assertEquals(plans.size,plans.map{MiniAddressApplications.choice(it,"1840")}.distinct().size)
        assertTrue(MiniUdsAuto.find("1840 EBS").all{it.block!=null && it.udsGroup!!.key in keys(2019)})
        assertTrue(MiniUdsAuto.find("1840 EBS").isNotEmpty())
        assertTrue(MiniAddressApplications.choice(MiniUdsAuto.plans.getValue("MB_60"),"2546")
            .contains("OM 470 Евро VI · 2017–2019"))
    }

    @Test fun eachNumericBadgeReachesOnlyTheDeclaredReaders(){
        val labels=MiniTruckRegistry.observed.single{it.maker==mb}.families.filter{
            MiniAddressMercedes.keys(it,null).isNotEmpty()
        }
        assertEquals(44,labels.size)
        for(model in labels){
            val families=MiniProtocolGuide.additional(mb,model)
            assertEquals(model,MiniAddressMercedes.keys(model,null),families.map{it.udsGroup!!.key}.toSet())
            for(year in 2011..2025){
                val options=addressed(mb,model,year)
                assertEquals("$model $year",MiniAddressMercedes.keys(model,year),options.map{it.udsGroup!!.key}.toSet())
                val garage=MiniGarageCard("owner",false,MiniGarageVehicle("1","Mercedes",model,"",year))
                assertEquals(options,families.filter{miniMatches(garage,it)})
                for(p in options){
                    assertSame(MiniUdsAuto.plans[p.udsGroup!!.key],p)
                    assertTrue(p.permitted(false))
                    assertTrue(p.primary.isNotEmpty() && p.primary.all{MiniReadCommands.routes(it).isNotEmpty()})
                    assertTrue(MiniDiagnosticSources.forYear(mb,model,year).isNotEmpty())
                }
            }
        }
    }

    @Test fun dAndTNeverShareAnAddressList(){
        val d=MiniUdsAuto.plans.getValue(MiniUdsRenault.D_ACM)
        val t=MiniUdsAuto.plans.getValue("RENAULT_T_EURO_VI")
        for(model in listOf("D","D210","D250","D280")){
            val variants=if(model=="D250" || model=="D280")listOf(d,MiniUdsAuto.plans.getValue(MiniUdsRenault.DTI8)) else listOf(d)
            assertEquals(variants,MiniProtocolGuide.additional(rt,model))
            for(year in 2017..2019){
                val options=addressed(rt,model,year)
                if(year==2018)assertTrue(options.isEmpty()) else assertEquals(variants,options)
            }
        }
        assertEquals(listOf(d,MiniUdsAuto.plans.getValue(MiniUdsRenault.DTI8)),addressed(rt,"D Wide",2018))
        assertTrue(addressed(rt,"D Wide",2019).isEmpty())
        for(model in listOf("T","T-Range","T430","T440","T520")){
            assertEquals(listOf(t),MiniProtocolGuide.additional(rt,model))
            assertEquals(listOf(t),addressed(rt,model,2019))
            assertTrue(addressed(rt,model,2011).isEmpty())
        }
        assertTrue(MiniProtocolGuide.additional(rt,"T430X").isEmpty())
        assertTrue(MiniProtocolGuide.cable(d).contains("X43"))
        assertEquals(1,d.primary.size)
        assertEquals(29,t.primary.size)
    }
}
