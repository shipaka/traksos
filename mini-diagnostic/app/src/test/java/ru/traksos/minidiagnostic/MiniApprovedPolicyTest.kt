package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniApprovedPolicyTest {
    private val dm=TruckJ1939.decode(65226,0,byteArrayOf(0,0,94,0,3,7,-1,-1))!!
    @Test fun brandSpecificCoordinatorIsNotBodyElectronics(){
        assertTrue(MiniOemBlockLabels.display("Scania",TruckSystem.VEHICLE_CONTROL).contains("COO"))
        assertTrue(MiniOemBlockLabels.display("Mercedes-Benz",TruckSystem.VEHICLE_CONTROL).contains("FR"))
        assertNull(MiniOemBlockLabels.hint("Scania",TruckSystem.BODY))
        assertNull(MiniOemBlockLabels.hint("MAN",TruckSystem.VEHICLE_CONTROL))
    }
    @Test fun coreKnowledgeNotRemovableAndAuxiliaryIsOptIn(){
        assertFalse(MiniKnowledgePolicy.removable(MiniKnowledgeKind.CORE_CODES))
        assertTrue(MiniKnowledgePolicy.removable(MiniKnowledgeKind.AUXILIARY_GUIDANCE))
        assertEquals(MiniKnowledgeAction.BUNDLED_OR_UPDATE,MiniKnowledgePolicy.action(MiniKnowledgeKind.CORE_CODES,true,false,false))
        assertEquals(MiniKnowledgeAction.FETCH_ON_DEMAND,MiniKnowledgePolicy.action(MiniKnowledgeKind.AUXILIARY_GUIDANCE,false,true,false))
        assertEquals(MiniKnowledgeAction.OPTIONAL_DOWNLOAD,MiniKnowledgePolicy.action(MiniKnowledgeKind.AUXILIARY_GUIDANCE,false,true,true))
        assertEquals(MiniKnowledgeAction.UNAVAILABLE,MiniKnowledgePolicy.action(MiniKnowledgeKind.AUXILIARY_GUIDANCE,false,false,false))
    }
    @Test fun pedalsAndSwitchesHaveOneSharedGroup(){
        val groups=MiniParameterCatalog.groups(TruckSystem.ENGINE)
        val g=groups.single{it.title.startsWith("Педали")}
        assertTrue(g.graphs.flatMap{it.channels}.map{it.id}.containsAll(listOf("pedal","brake_switch","clutch_switch","cruise_switch","pto_switch")))
        val ids=groups.flatMap{it.graphs}.flatMap{it.channels}.map{it.id}
        assertEquals(ids.size,ids.distinct().size)
    }
    @Test fun countOfReadsIsNotEcuOccurrenceCount(){
        val a=MiniFaultTimeline.fromDm("truck1",TruckSystem.ENGINE,"scan1",100,dm)
        val b=MiniFaultTimeline.fromDm("truck1",TruckSystem.ENGINE,"scan2",200,dm.copy(kind=TruckDmKind.PREVIOUS))
        val other=MiniFaultTimeline.fromDm("truck2",TruckSystem.ENGINE,"scan3",300,dm)
        val summary=MiniFaultTimeline.summarize(a+a+b+other,"truck1").single()
        assertEquals(2,summary.observationCount)
        assertEquals(7,summary.ecuCount!!)
        assertEquals(100L,summary.firstMs)
        assertEquals(200L,summary.lastMs)
        assertFalse(summary.lastActive)
    }
    @Test fun sameCodeInDifferentBlocksStaysSeparate(){
        val a=MiniFaultTimeline.fromDm("truck1",TruckSystem.ENGINE,"scan1",100,dm)
        val b=MiniFaultTimeline.fromDm("truck1",TruckSystem.TRANSMISSION,"scan1",100,dm)
        assertEquals(2,MiniFaultTimeline.summarize(a+b,"truck1").size)
        assertEquals(1,MiniFaultTimeline.summarize(a+b,"truck1",TruckSystem.ENGINE).size)
        assertTrue(MiniFaultTimeline.fromDm("",TruckSystem.ENGINE,"scan1",100,dm).isEmpty())
    }
    @Test fun missingObservationDoesNotClearOrInventFault(){
        val a=MiniFaultTimeline.fromDm("truck1",TruckSystem.ENGINE,"scan1",100,dm)
        val b=MiniFaultTimeline.fromDm("truck1",TruckSystem.ENGINE,"scan2",200,dm.copy(codes=emptyList(),explicitNoCodes=true))
        val last=MiniFaultTimeline.summarize(a+b,"truck1").single()
        assertTrue(last.lastActive)
        assertEquals(100L,last.lastMs)
    }
}
