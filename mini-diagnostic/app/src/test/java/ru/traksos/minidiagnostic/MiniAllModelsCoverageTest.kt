package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniAllModelsCoverageTest {
    @Test fun registryPreservesEverySourceRowAndOriginalSelections(){
        assertEquals(1213,MiniTruckRegistry.observed.sumOf{it.families.size})
        assertEquals(111,MiniTruckRegistry.observed.size)
        assertEquals(1820,TruckCatalog.candidates.sumOf{it.families.size})
        assertEquals(139,TruckCatalog.candidates.size)
        TruckCatalog.curatedCandidates.forEach{old->
            val actual=TruckCatalog.candidates.single{it.maker==old.maker}
            assertTrue(old.families.all{it in actual.families})
        }
        assertTrue(MiniTruckRegistry.observed.all{row->
            val actual=TruckCatalog.candidates.single{it.maker==row.maker}
            row.families.all{model->actual.families.any{it.equals(model,ignoreCase=true)}}
        })
        assertTrue(TruckCatalog.candidates.all{it.families.map{m->m.lowercase(java.util.Locale.ROOT)}.distinct().size==it.families.size})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun auditNeverCopiesFamilyReferencesToOtherModels(){
        val fh=MiniModelCoverageIndex.forTruck("Volvo","FH")
        assertTrue(fh.powertrainNames>0)
        assertTrue(MiniModelCoverageIndex.forTruck("Volvo","FL").powertrainNames>0)
        assertEquals(0,MiniModelCoverageIndex.forTruck("Volvo","FL").blockNames)
        assertTrue(MiniModelCoverageIndex.forTruck("SITRAK","C9H").powertrainNames>0)
        assertEquals(0,MiniModelCoverageIndex.forTruck("SITRAK","C9H").blockNames)
        assertTrue(MiniModelCoverageIndex.forTruck("КамАЗ","54901").blockNames>0)
        assertTrue(MiniModelCoverageIndex.forTruck("DAF","XF 105").scopedCodeObservations>0)
        assertEquals(0,MiniModelCoverageIndex.forTruck("DAF","XF").scopedCodeObservations)
        assertTrue(MiniModelCoverageIndex.forTruck("Mercedes-Benz","Axor").scopedManualCodes>0)
        listOf("Actros 1","Actros 2","Actros 3","Actros 4","Axor 1","Axor 2","Atego 1","Atego 2","Arocs","Antos").forEach { model ->
            assertTrue(model, MiniModelCoverageIndex.forTruck("Mercedes-Benz",model).scopedManualCodes>0)
        }
        listOf("Actros 5","Actros L","Atego 3","eActros","eEconic").forEach { model ->
            assertEquals(model,0,MiniModelCoverageIndex.forTruck("Mercedes-Benz",model).scopedManualCodes)
        }
        assertTrue(MiniModelCoverageIndex.forTruck("DAF","CF65").scopedManualCodes>0)
        assertEquals(0,MiniModelCoverageIndex.forTruck("DAF","CF").scopedManualCodes)
        assertTrue(MiniModelCoverageIndex.forTruck("Volvo","VN").scopedManualCodes>0)
        assertTrue(MiniModelCoverageIndex.forTruck("International","Prostar").scopedManualCodes>0)
        assertEquals(645,MiniModelCoverageIndex.allTrucks().count{it.hasLinkedEvidence})
        assertTrue(MiniModelCoverageIndex.allTrucks().none{it.liveVerified})
    }
    @Test fun trailerModelsDoNotEstablishEcuSupport(){
        assertEquals(109,MiniTrailerModelCatalog.count)
        assertEquals(7,MiniTrailerModelCatalog.makes.size)
        assertTrue(MiniTrailerModelCatalog.makes.all{it.source.startsWith("https://")&&it.models.distinct().size==it.models.size})
    }
}
