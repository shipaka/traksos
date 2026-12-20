package ru.traksos.minidiagnostic

import org.junit.Test

class MiniEcuIndexTest {
    private val key=MiniFaultKey("A",TruckSystem.ENGINE,11,190,3)
    @Test fun numericFieldsAreExact(){
        check(MiniEcuQuery("SA 11 spn:190 FMI=03").matches(key))
        check(!MiniEcuQuery("SA 1").matches(key))
        check(!MiniEcuQuery("spn19").matches(key))
        check(!MiniEcuQuery("FMI 3 FMI 4").matches(key))
    }
    @Test fun hexAndTextCanBeCombined(){
        val q=MiniEcuQuery("двигатель SA 0x0B")
        check(q.matches(key) && q.text=="двигатель")
        check(!q.matches(key.copy(source=0)))
        check(miniSourceDisplay(11)=="SA 11 (0x0B)")
    }
    @Test fun invalidOrUnknownInputDoesNotSelectEverything(){
        check(!MiniEcuQuery("SPN 999999999999999").matches(key))
        check(MiniEcuQuery("SA 0xZZ").text=="SA 0xZZ")
        check(MiniEcuQuery("190").text=="190")
    }
    @Test fun reportKeepsDistinctAddressesAndPrioritizesActive(){
        fun item(k:MiniFaultKey,active:Boolean,time:Long)=MiniFaultSummary(k,time,time,1,active,null)
        val a=item(key,true,2)
        val b=item(key.copy(source=1),false,4)
        val c=item(key.copy(system=TruckSystem.BRAKES),false,5)
        val blocks=miniRecordedBlocks(listOf(c,a,b))
        check(blocks.map{it.key}==listOf(TruckSystem.ENGINE,TruckSystem.BRAKES))
        check(blocks.first().value==listOf(a,b))
        check(miniRecordedBlocks(emptyList()).isEmpty())
    }
}
