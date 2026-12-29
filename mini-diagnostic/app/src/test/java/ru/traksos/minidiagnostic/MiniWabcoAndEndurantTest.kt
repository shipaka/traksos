package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniWabcoAndEndurantTest {
    @Test fun exactProfileCountsAndNoCrossMatch(){
        fun count(profile:MiniWabcoProfile,vararg spns:Int)=spns.sumOf{n->
            (0..31).count{profile.find(n,it)!=null}
        }
        assertEquals(219,count(MiniWabcoProfile.IABS,3,4,5,6,7,9,75,109,118,144,251,253,254,1264,1440,1441,1456,1457,1458,1459,1472,1473,1474,1475,1568,1632,1633,1648,1649,1664,1665,1680,1681,1760,1761,1792,1808,1809,1824,1840,1841,1856,1857,2016,2080,2096,2128,2192,2208,2256,2272,2352,2672,2688,2752,2753,3392,3393,3712,4050))
        assertEquals(39,count(MiniWabcoProfile.ECAS12,274430,274214,274215,274216,274217,274218,274268,274274,274407,274236,274237,274238,274244,274195,274180,274182,274183,274210,274219,274209,274223,274224,274225))
        assertEquals(95,count(MiniWabcoProfile.ECAS24,254,38,39,40,41,42,92,95,98,231,60,61,62,63,65,68,69,73,74,75,76,77,78,79,80,101,103,16,17,18,19,22,24,25,26,27,46,97,29,1,2,3,4,5,6,7,8,9,44))
        assertEquals(140,count(MiniWabcoProfile.ABS_E,789,790,791,792,793,794,802,803,806,807,810,811,1045,1049,1050,1052,1055,1056,1069,1204,2622,520210,1807,3509,639,627,631,630,629))
        val trailer=MiniWabcoProfile.IABS
        assertTrue(trailer.display(MiniDtcQuery(true,"3","5"))!!.contains("Обрыв"))
        assertTrue(trailer.display(MiniDtcQuery(true,"3"))!!.contains("FMI 13"))
        assertFalse(trailer.display(MiniDtcQuery(true,"3","0"))!!.contains("FMI 1 ·"))
        assertNull(trailer.display(MiniDtcQuery(true,"3","32")))
        assertNull(trailer.display(MiniDtcQuery(false,"3")))
        assertTrue(MiniWabcoProfile.ECAS24.find(3,5)!!.contains("Клапан"))
        assertNull(MiniWabcoProfile.ECAS12.find(3,5))
        assertNull(MiniWabcoProfile.ABS_E.find(790,2))
        assertTrue(MiniWabcoProfile.IABS.find(1456,4)!!.contains("плюс"))
    }

    @Test fun endurantIndexRoundTrip(){
        for(xd in listOf(false,true)){
            val model=if(xd)"XD" else "HD"
            val rows=if(xd)MiniEndurant.xd else MiniEndurant.hd
            assertEquals(if(xd)143 else 126,rows.size)
            val keys=mutableSetOf<Pair<Int,Int>>()
            for(r in rows){
                assertTrue(r.spn in 1..524286)
                assertTrue(MiniEndurant.byCode("$model "+r.fc)!!.contains(r.title))
                for(f in r.fmis){
                    assertTrue(f in 0..31)
                    assertTrue(keys.add(r.spn to f))
                    assertTrue(MiniEndurant.find(xd,r.spn,f)!!.contains(r.title))
                }
            }
            assertEquals(if(xd)878 else 763,keys.size)
        }
        assertTrue(MiniEndurant.find(true,5052,0)!!.contains("345"))
        assertTrue(MiniEndurant.find(true,5052,7)!!.contains("949"))
        assertNull(MiniEndurant.find(false,5052,7))
        assertNull(MiniEndurant.byCode("949"))
        assertNull(MiniEndurant.byCode("HD 949"))
        assertNull(MiniLocalCodes.variants(5052,7,TruckSystem.BRAKES))
        assertTrue(MiniLocalCodes.variants(5052,7,TruckSystem.TRANSMISSION)!!.contains("XD"))
    }
}
