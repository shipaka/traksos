package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TrailerOptiTirePlcReferenceTest {
    private val opti=DisplayReferenceEdition.WABCO_OPTITIRE_SMARTBOARD_2020
    private val plc=DisplayReferenceEdition.HALDEX_PLC_SELECT_2M_NA_2021
    private val aux=DisplayReferenceEdition.HALDEX_PLC_SELECT_PLUS_2M_AUX_NA_2021
    @Test fun exactPrintedOptiTireFieldsNotSyntheticPairsOrRanges(){
        val expected=setOf("639","927","928","929","1121","3054","3154","3500")
        assertEquals(expected,TrailerOptiTirePlcReference.keys(opti))
        expected.forEach{key->
            val hit=DisplayReferenceLookup.find(opti,key)!!
            assertFalse(hit.exactPair);assertNull(hit.condition)
            assertEquals(TrailerOptiTirePlcReference.OPTITIRE_SOURCE,hit.source)
            assertNull(MiniFullRepairCatalog.display(opti,key))
        }
        assertTrue(DisplayReferenceLookup.find(opti,"3054")!!.component!!.contains("Давление"))
        assertFalse(DisplayReferenceLookup.find(opti,"3054")!!.component!!.contains("Утечка"))
        assertTrue(DisplayReferenceLookup.find(opti,"3154")!!.component!!.contains("Утечка"))
        listOf("639/03","639/00","3012","3112","3411","3011","3111","3410","SPN 639","0639","3501").forEach{assertNull(it,DisplayReferenceLookup.find(opti,it))}
    }
    @Test fun northAmericanEditionsAreSpecific(){
        assertTrue(DisplayReferenceLookup.find(plc,"23")!!.exactPair)
        assertTrue(DisplayReferenceLookup.find(plc,"23")!!.component!!.contains("S2A"))
        assertNull(DisplayReferenceLookup.find(aux,"23"));assertNull(DisplayReferenceLookup.find(plc,"31"))
        for(i in 31..35){
            val r=DisplayReferenceLookup.find(aux,i.toString())!!
            assertTrue(r.exactPair);assertTrue(r.component!!.contains((i-30).toString()))
            assertTrue(r.component!!.contains(if(i<=32)"выход" else "вход"))
            assertTrue(r.condition!!.contains("не подтверждает исправность"));assertNotNull(MiniFullRepairCatalog.display(aux,i.toString()))
            assertNull(DisplayReferenceLookup.find(plc,i.toString()))
        }
        for(key in listOf("023","SPN 23","23/0","31/0","031","36")){
            assertNull(DisplayReferenceLookup.find(plc,key));assertNull(DisplayReferenceLookup.find(aux,key))
        }
        assertTrue(plc.title.contains("Северная Америка"));assertTrue(aux.title.contains("Северная Америка"))
    }
    @Test fun manualBatchAndExportRemainScopedAndNoAutoTargets(){
        val batch=DisplayReferenceBatch.review(opti,"639\n3054\n3154\n639/03","zf-tebs-e")!!
        assertTrue(batch.outsideSelectedFamily);assertEquals(3,batch.partial);assertEquals(1,batch.unknown);assertEquals(0,batch.exact)
        assertEquals(DisplayBatchSourceClass.AUXILIARY,batch.sourceClass)
        val auxBatch=DisplayReferenceBatch.review(aux,"31\n32\n23","haldex-eb3")!!
        assertTrue(auxBatch.outsideSelectedFamily);assertEquals(2,auxBatch.exact);assertEquals(1,auxBatch.unknown)
        val editions=setOf(opti,plc,aux)
        assertTrue(ReferenceSelection.targetIds.all{ReferenceSelection.forTarget(it).none{it in editions}})
        val rows=LegacyTrailerReferenceExport.rows().filter{it.family in editions.map{e->"trailer:"+e.name}}
        assertEquals(14,rows.size);assertEquals(14,rows.distinctBy{Triple(it.family,it.format,it.code)}.size)
        assertEquals(8,rows.count{it.family=="trailer:"+opti.name&&it.format=="display_component_only"})
        assertEquals(6,rows.count{it.format=="display_reference"&&it.scope.contains("Северная Америка")})
        assertTrue(rows.all{it.scope.contains("не ")&&it.source.startsWith("https://")})
    }
}
