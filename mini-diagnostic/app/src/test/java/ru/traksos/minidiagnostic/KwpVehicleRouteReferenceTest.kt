package ru.traksos.minidiagnostic
import org.junit.Test
class KwpVehicleRouteReferenceTest {
    private val r=KwpVehicleRouteReference
    @Test fun exactModelYearAndNoFallback(){
        check(r.candidates("Mercedes-Benz","Actros MP2",2003).single().lines.single().pin==7)
        check(r.candidates("Mercedes-Benz","Actros MP3",2009).isEmpty())
        check(r.candidates("MAN","TGA",null).isEmpty())
        check(r.candidates("MAN","TGA",1989).isEmpty())
        check(r.candidates("Volvo","FH",2010).isEmpty())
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
    @Test fun referenceCountsAndDistinctPins(){
        check(r.editions.size==6 && r.editions.sumOf{it.lines.size}==22)
        check(r.editions.all{it.lines.map{l->l.pin}.distinct().size==it.lines.size})
    }
}
