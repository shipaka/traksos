package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniServiceEvidenceTest {
    private val sae=MiniServiceEvidence.Protocol.J1939_73
    private val low=CdpJ1939Route.CAN_6_14_250
    private val high=CdpJ1939Route.CAN_6_14_500
    private val other=CdpJ1939Route.CAN_3_11_250
    private fun truck(make:String,model:String,year:Int)=requireNotNull(MiniSelectedRead.truck(
        VehicleKind.TRUCK,TruckCandidate(make,listOf(model)),model,year,null))
    private fun proof(v:MiniSelectedRead,r:CdpJ1939Route)=
        requireNotNull(MiniServiceEvidence.Proof.checked(v,listOf(r),sae,true,true,scaniaGenerationChecked=v.make=="Scania"))

    @Test fun exactMenuWindowsAcrossAllFourteenMakes(){
        val menu=MiniDiagnosticGaps.trucks.associateBy{it.make to it.model}
        val cases=mutableSetOf<Pair<String,String>>()
        var years=0
        var liveChoices=0
        for(row in MiniServiceEvidence.rows){
            assertTrue(row.sources.all{it.startsWith("https://")})
            assertTrue(row.sources.size>=3)
            for(model in row.models){
                val key=row.make to model
                assertTrue(key.toString(),cases.add(key))
                val item=menu.getValue(key)
                assertTrue(item.years.containsAll(row.years.toList()))
                assertTrue(miniCatalogModelAvailable(MiniReadBranch.NETWORK,row.make,model))
                for(y in item.years){
                    val v=truck(row.make,model,y)
                    if(y !in row.years){
                        assertNull(MiniServiceEvidence.find(v))
                        continue
                    }
                    years++
                    assertSame(row,MiniServiceEvidence.find(v))
                    assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(v.make,v.model,y))
                    assertTrue(miniCatalogYearAvailable(MiniReadBranch.NETWORK,v.make,v.model,y))
                    assertTrue(miniGuidedReadAllowed(MiniReadBranch.NETWORK,v))
                    assertTrue(MiniSelectedSae.requiresDocumentDialog(v,MiniReadBranch.NETWORK))
                    assertFalse(MiniSelectedSae.requiresDocumentDialog(v,MiniReadBranch.OEM))
                    val offer=requireNotNull(MiniConnectionCatalog.plan(v).sae){v.label}
                    assertEquals(v.label,v,offer.service)
                    assertTrue(offer.automaticRoutes().isEmpty())
                    assertEquals(row.family.lines,offer.routes)
                    assertTrue(MiniNinePinRead.availableLines(v,false).isEmpty())
                    assertNull(MiniServiceEvidence.find(v.forSystem(TruckSystem.BRAKES)))
                    assertNull(MiniSelectedSae.offer(v.forSystem(TruckSystem.BRAKES)))
                    assertFalse(offer.allows(emptyList(),true,false))
                    for(line in offer.routes){
                        val one=listOf(line)
                        for(branch in MiniReadBranch.entries)
                            assertTrue(branch.resolve(v,null,one,line,false) is MiniAutoRead.Blocked)
                        assertFalse(offer.allows(one,true,false))
                        val checked=proof(v,line)
                        assertTrue(offer.allows(one,true,false,checked))
                        assertFalse(offer.allows(one,false,false,checked))
                        assertFalse(offer.allows(one,true,true,checked))
                        assertFalse(offer.allows(listOf(low,high),true,false,checked))
                        assertFalse(offer.allows(listOf(other),true,false,checked))
                        assertTrue(offer.events(one,true,false,checked).contains("SELECTED_SAE_LINE_"+line.name))
                        liveChoices++
                    }
                }
            }
        }
        assertEquals(14,MiniServiceEvidence.makes.size)
        assertEquals(194,cases.size)
        assertEquals(1165,years)
        assertEquals(2317,liveChoices)
    }
    @Test fun doNotTreatTheEquipmentLabelAsAProtocol(){
        val v=truck("Scania","R450 Euro 6 2017–2024",2020)
        val offer=requireNotNull(MiniSelectedSae.offer(v))
        assertTrue(offer.note.contains("DC13 148 / 164"))
        assertTrue(offer.note.contains("ISO 27145"))
        assertEquals(MiniDiagnosticGaps.Step.MANUAL,MiniDiagnosticGaps.inspect(v.make,v.model,v.year)?.step)
        assertTrue(offer.note.contains("9742B"))
        assertNull(MiniServiceEvidence.Proof.checked(v,listOf(low),sae,true,true))
        for(p in listOf(MiniServiceEvidence.Protocol.UNKNOWN,MiniServiceEvidence.Protocol.OTHER)){
            assertNull(MiniServiceEvidence.Proof.checked(v,listOf(low),p,true,true,true))
        }
        assertNull(MiniServiceEvidence.Proof.checked(v,listOf(low),sae,false,true,true))
        assertNull(MiniServiceEvidence.Proof.checked(v,listOf(low),sae,true,false,true))
        assertNull(MiniServiceEvidence.Proof.checked(v,listOf(low,high),sae,true,true,true))
        assertNull(MiniServiceEvidence.Proof.checked(v,listOf(other),sae,true,true,true))
        val checked=proof(v,low)
        assertFalse(offer.allows(listOf(high),true,false,checked))
        assertEquals(listOf(high),offer.toggle(listOf(low),high,true))
        for(otherTruck in listOf(truck("Scania",v.model,2021),truck("Scania","S450",2020))){
            assertFalse(requireNotNull(MiniSelectedSae.offer(otherTruck)).allows(listOf(low),true,false,checked))
        }
        assertNull(MiniServiceEvidence.find(truck("Scania","R480 Euro 6 2017–2024",2020)))
        assertNull(MiniServiceEvidence.find(truck("Scania","R770 Euro 6 2017–2024",2018)))
        assertNull(MiniServiceEvidence.find(truck("Scania","G",2011)))
        assertNull(MiniServiceEvidence.find(truck("Mercedes-Benz","Actros MP3",2013)))
        assertNull(MiniServiceEvidence.find(truck("IVECO","Eurocargo Euro 4/5",2012)))
        assertNull(MiniServiceEvidence.find(truck("Volvo","FH Aero Electric",2025)))
        assertNull(MiniServiceEvidence.find(truck("Daimler","Actros",2022)))
    }
    @Test fun singleSpeedStillRequiresExplicitSelection(){
        val older=truck("Freightliner","Columbia",2001)
        val newer=truck("Isuzu","FTR",2023)
        assertEquals(listOf(low),MiniSelectedSae.offer(older)?.routes)
        assertEquals(listOf(high),MiniSelectedSae.offer(newer)?.routes)
        assertNull(MiniServiceEvidence.Proof.checked(older,listOf(high),sae,true,true))
        assertNull(MiniServiceEvidence.Proof.checked(newer,listOf(low),sae,true,true))
        assertNull(MiniServiceEvidence.find(truck("Isuzu","FTR",2016)))
        assertNull(MiniServiceEvidence.find(truck("Isuzu","F series",2023)))
        assertEquals(MiniDiagnosticGaps.Step.LINK,MiniDiagnosticGaps.inspect("Isuzu","F series",2016)?.step)
    }

    @Test fun brandDocumentsAreSeparateFromTheModelAndRoute() {
        val makes=MiniDiagnosticGaps.trucks.map{it.make}.toSet()
        assertEquals(28,MiniChassisDocuments.makes.size)
        for(make in MiniChassisDocuments.makes){
            assertTrue(make,make in makes)
            val guide=requireNotNull(MiniChassisDocuments.forMake(make))
            assertTrue(guide.note.isNotBlank() && guide.sources.isNotEmpty())
            assertTrue(guide.sources.all{it.first.isNotBlank() && it.second.startsWith("https://")})
        }
        assertNull(MiniChassisDocuments.forMake("DAFxx"))
        assertNull(MiniChassisDocuments.forMake("WABCO"))
        assertTrue(requireNotNull(MiniChassisDocuments.forMake("DAF")).references.contains("rmi.daf.com"))
        val old=truck("DAF","XF",2010)
        assertNull(MiniSelectedSae.offer(old))
        assertEquals(MiniNetworkCoverage.UNBOUND,MiniNetworkCoverageIndex.status(old.make,old.model,old.year))
    }
}
