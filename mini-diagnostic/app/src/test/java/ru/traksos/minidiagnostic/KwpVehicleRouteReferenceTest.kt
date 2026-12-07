package ru.traksos.minidiagnostic
import org.junit.Test
class KwpVehicleRouteReferenceTest {
    private val r=KwpVehicleRouteReference
    @Test fun exactModelYearAndNoFallback(){
        check(r.candidates("Mercedes-Benz","Actros MP2",2003).single().lines.single().pin==7)
        check(r.candidates("Mercedes-Benz","Actros MP3",2009).isEmpty())
        check(r.candidates("MAN","TGA",null).isEmpty())
        check(r.candidates("MAN","TGA",1989).isEmpty())
        check(r.candidates("Volvo","FE",2010).isEmpty())
    }
    @Test fun manConnectorChangesPin(){
        val e=r.candidates("MAN","TGA",2005)
        check(e.size==2 && e.map{it.lines.single().pin}==listOf(4,3))
    }
    @Test fun dafVariantsMustNotBeCombined(){
        val lf=r.candidates("DAF","CF65",2009).single()
        val xf=r.candidates("DAF","XF",2009).single()
        check(lf.lines.map{it.pin}==listOf(3,8,9,12,15))
        check(xf.lines.map{it.pin}==listOf(2,3,8,10,11,12,13,15))
        check(9 !in xf.lines.map{it.pin} && 10 !in lf.lines.map{it.pin})
    }
    @Test fun ivecoHistoricalLinesAreVehicleSideOnly(){
        val e=r.candidates("Iveco","Eurocargo Tector",2003).single()
        check(e.lines.map{it.pin}==listOf(2,4,10,12,14,16))
        check(e.lines.first{it.pin==12}.name.startsWith("Иммобилайзер"))
        check(r.editions.all{r.liveProfilesForReference(it.id).isEmpty()})
    }
    @Test fun kamazAbsPinOneOnlyAfter2020(){
        val e=r.editions.single{it.id=="kamaz-j1962-sm"}
        check(r.linesForYear(e,2020).map{it.pin}==listOf(7,9))
        check(r.linesForYear(e,2021).map{it.pin}==listOf(7,9,1))
        check(e.buses.map{it.pinA to it.pinB}==listOf("6" to "14","12" to "13"))
    }
    @Test fun mazAbsVariantsAndConnectorTypesRemainDistinct(){
        val e=r.editions.single{it.id=="maz-j1962-sm"}
        check(e.lines.single{it.pin==3}.name=="WABCO ABS")
        check(e.lines.single{it.pin==9}.name.contains("Knorr"))
        val round=r.editions.single{it.id=="maz-206-benz14"}
        check(round.lines.map{it.pin}==listOf(5,14) && round.buses.isEmpty())
        val iso=r.editions.single{it.id=="maz-iso16-knorr"}
        check(iso.lines.single().pin==8)
    }
    @Test fun volvoSamePinsDifferentProtocolsCannotAuthorizeLive(){
        val e=r.candidates("Volvo","FH12",2003)
        check(e.size==2 && e.all{it.lines.isEmpty()})
        check(e.map{it.buses.single().kind}.toSet()==setOf(KwpVehicleRouteReference.BusKind.CAN,KwpVehicleRouteReference.BusKind.J1708))
        check(e.all{it.level==KwpVehicleRouteReference.SourceLevel.SECONDARY_CONFLICTING})
        check(e.all{r.liveProfilesForReference(it.id).isEmpty()})
    }
    @Test fun scaniaLegacyCandidateDoesNotAuthorizeLaterGenerations(){
        val e=r.candidates("Scania","R-124",2003).single()
        check(e.level==KwpVehicleRouteReference.SourceLevel.SECONDARY_UNCONFIRMED)
        check(e.lines.single().pin==8 && r.liveProfilesForReference(e.id).isEmpty())
        check(r.candidates("Scania","R",2008).isEmpty())
    }
    @Test fun referenceCountsAndDistinctPins(){
        check(r.editions.size==17 && r.editions.sumOf{it.lines.size}==34 && r.editions.sumOf{it.buses.size}==12)
        check(r.editions.all{it.lines.map{l->l.pin}.distinct().size==it.lines.size})
    }
}
