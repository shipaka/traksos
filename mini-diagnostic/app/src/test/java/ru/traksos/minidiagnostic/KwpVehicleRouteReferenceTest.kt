package ru.traksos.minidiagnostic
import org.junit.Test
class KwpVehicleRouteReferenceTest {
    private val r=KwpVehicleRouteReference
    @Test fun exactModelYearAndNoFallback(){
        check(r.candidates("Mercedes-Benz","Actros MP2",2003).single{it.id=="mb-mp2-x13"}.lines.single().pin==7)
        check(r.candidates("Mercedes-Benz","Actros MP3",2009).single().lines.isEmpty())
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
        check(r.candidates("Scania","R",2008).single().lines.isEmpty())
    }
    @Test fun trakkerTwoSocketsDoNotShareKline(){
        val e=r.candidates("Iveco","Trakker",2007)
        val round=e.single{it.id=="iveco-trakker-72021"}
        val blue=e.single{it.id=="iveco-trakker-obd-blue"}
        check(round.lines.map{it.pin}==listOf(2,4,6,8,10,12,14,16,18))
        check(round.lines.single{it.pin==12}.name=="VCM")
        check(blue.lines.isEmpty() && blue.buses.single().pinA=="6")
        check(round.buses.single().pinA=="21")
        check(r.candidates("Iveco","Eurocargo MY2008",2008).isEmpty())
    }
    @Test fun fotonPolarityConflictAndExactModels(){
        val e=r.candidates("Foton","Auman EST-M",2022).single()
        check(e.lines.map{it.pin}==listOf(7,9))
        check(e.level==KwpVehicleRouteReference.SourceLevel.SECONDARY_CONFLICTING)
        check(r.liveProfilesForReference(e.id).isEmpty())
        check(r.candidates("Foton","Auman EST",2022).isEmpty())
        check(r.candidates("SHACMAN","X3000",2022).isEmpty())
    }
    @Test fun mercedesTrainingDoesNotAuthorizeMP3(){
        val e=r.candidates("Mercedes-Benz","Axor 2",2011).single()
        check(e.lines.single().pin==7 && e.buses.single().pinB=="14")
        check(e.level==KwpVehicleRouteReference.SourceLevel.SECONDARY_CONFLICTING)
        check(r.candidates("Mercedes-Benz","Actros MP3",2010).all{it.lines.isEmpty() && it.buses.isEmpty()})
    }
    @Test fun stralisBc2RoutesAreNotGeneralStralis(){
        val e=r.candidates("Iveco","Stralis BC2",2007)
        check(e.size==2 && r.candidates("Iveco","Stralis",2007).isEmpty())
        val round=e.single{it.id=="iveco-stralis-bc2-72021"}
        check(round.lines.size==9 && round.buses.single().bitrateKbps==250)
        check(e.single{it.id=="iveco-stralis-bc2-blue"}.lines.isEmpty())
    }
    @Test fun new682ThreeConnectorsHaveDistinctAssignments(){
        val e=r.candidates("Iveco","New 682",2012)
        check(e.size==3)
        check(e.single{it.id=="iveco-682-round-72021"}.lines.map{it.pin}==listOf(2,4,14))
        check(e.single{it.id=="iveco-682-blue-72069"}.lines.single().pin==7)
        val seven=e.single{it.id=="iveco-682-seven"}
        check(seven.lines.single().pin==5 && seven.buses.single().pinA=="2" && seven.buses.single().pinB=="3")
        check(e.all{r.liveProfilesForReference(it.id).isEmpty()})
    }
    @Test fun eurocargoPartialDoesNotInferSocketCan(){
        val e=r.candidates("Iveco","Eurocargo 12–18 т (2008)",2008).single()
        check(e.lines.single().pin==14 && e.lines.single().endpoint=="Чёрный разъём B:1")
        check(e.buses.isEmpty() && r.liveProfilesForReference(e.id).isEmpty())
        check(r.candidates("Iveco","Eurocargo MY2008",2008).isEmpty())
    }
    @Test fun scaniaConnectorFamiliesRemainSeparate(){
        val old=r.candidates("Scania","R-124",2003).single()
        val modern=r.candidates("Scania","R",2008).single()
        check(old.lines.single().pin==8 && old.buses.isEmpty())
        check(modern.lines.isEmpty() && modern.buses.single().pinA=="6" && modern.buses.single().pinB=="14")
        check(modern.level==KwpVehicleRouteReference.SourceLevel.SECONDARY_UNCONFIRMED)
        check(r.liveProfilesForReference(modern.id).isEmpty())
    }
    @Test fun northAmericanVolvoDoesNotMatchEuropeanFH(){
        val na=r.candidates("Volvo","North America — бюллетень 371/44",2004).single()
        check(na.buses.map{it.pinA to it.pinB}==listOf("C" to "D","F" to "G"))
        check(r.candidates("Volvo","FH",2004).none{it.id==na.id})
    }
    @Test fun mercedesPartialConnectorAndGatewayDoNotInferSocketPins(){
        val gm=r.candidates("Mercedes-Benz","Actros MP3",2009).single()
        val cgw=r.candidates("Mercedes-Benz","Actros MP4",2012).single()
        check(gm.excluded.contains("F25-A7") && gm.excluded.contains("F17-A7"))
        check(cgw.scope.contains("CAN 10") && cgw.scope.contains("A2"))
        check(listOf(gm,cgw).all{it.lines.isEmpty() && it.buses.isEmpty() && r.liveProfilesForReference(it.id).isEmpty()})
    }
    @Test fun x6000HasFourDistinctCanNetworksWithDocumentedSpeeds(){
        val e=r.candidates("SHACMAN","X6000",2025).single()
        check(e.lines.isEmpty())
        check(e.buses.map{Triple(it.pinA,it.pinB,it.bitrateKbps)}==
            listOf(Triple("6","14",500),Triple("1","9",1000),Triple("2","10",250),Triple("3","11",500)))
        check(e.buses.flatMap{listOf(it.pinA,it.pinB)}.distinct().size==8)
        check(e.scope.contains("Полярность"))
        check(r.liveProfilesForReference(e.id).isEmpty())
        check(r.candidates("SHACMAN","X3000",2025).isEmpty())
    }
    @Test fun renaultEuro4ClimatePinIsSpecificToMagnum(){
        val p=r.candidates("Renault","Premium Distribution Euro 4",2006).single()
        val m=r.candidates("Renault","Magnum Euro 4",2006).single()
        check(p.lines.map{it.pin}==listOf(7))
        check(m.lines.map{it.pin}==listOf(7,8))
        check(m.lines.single{it.pin==8}.wire=="041")
        check(p.lines.single().wire=="851")
        for(e in listOf(p,m)){
            check(e.buses.map{it.kind to (it.pinA to it.pinB)}==listOf(
                KwpVehicleRouteReference.BusKind.CAN to ("6" to "14"),
                KwpVehicleRouteReference.BusKind.J1708 to ("12" to "13")))
            check(r.liveProfilesForReference(e.id).isEmpty())
            check(e.lines.none{it.pin in setOf(1,4,5,16,17,18)})
        }
        check(r.candidates("Renault","Magnum",2006).none{it.id==m.id})
    }
    @Test fun referenceCountsAndDistinctPins(){
        check(r.editions.size==34 && r.editions.sumOf{it.lines.size}==64 && r.editions.sumOf{it.buses.size}==32)
        check(r.editions.all{it.lines.map{l->l.pin}.distinct().size==it.lines.size})
    }
}
