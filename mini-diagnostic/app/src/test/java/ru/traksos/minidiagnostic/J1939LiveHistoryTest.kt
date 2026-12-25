package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class J1939LiveHistoryTest {
    private fun field(route: String="A", source: Int=0, pgn:Int=61444, unit:String="об/мин", spn:Int=190,
                      channel:String="rpm") = J1939LiveField(J1939LiveKey(route,source,pgn,channel),channel,"group",spn,unit)
    private fun batch(t:Long, vararg fields: Pair<J1939LiveField,Double?>, route:String="A", pgn:Int=61444) =
        J1939LiveBatch(route,pgn,t,fields.map{ J1939LiveValue(it.first,it.second) })
    @Test fun historyKeepsFiveSamplesAndBoundsMemory() {
        var rows=emptyList<Int>()
        repeat(200){rows=J1939LiveHistory.append(rows,it)}
        assertEquals(128,rows.size); assertEquals(72,rows.first())
        val f=field()
        val series=J1939LiveHistory.series((0..4).map{batch(it*1000L,f to it.toDouble())}).single()
        assertEquals(listOf(0.0,1.0,2.0,3.0,4.0),series.points.map{it.value})
    }
    @Test fun entire66GroupSweepFits() {
        val batches=(61000..61065).mapIndexed { i,pgn ->
            val f=field(pgn=pgn);batch(i*1000L,f to i.toDouble(),pgn=pgn)
        }
        assertEquals(66,J1939LiveHistory.series(batches).size)
    }
    @Test fun sourcesRoutesAndGroupsDoNotMerge() {
        val a=field();val b=field(source=3);val c=field(route="B");val d=field(pgn=65262)
        val series=J1939LiveHistory.series(listOf(batch(0,a to 1.0,b to 3.0),batch(1000,c to 5.0,route="B"),
            batch(1000,d to 8.0,pgn=65262),batch(2000,a to 2.0)))
        assertEquals(4,series.size)
        assertEquals(listOf(1.0,2.0),series.single{it.field==a}.points.map{it.value})
        assertEquals(listOf(3.0,null),series.single{it.field==b}.points.map{it.value})
        assertEquals(5.0,series.single{it.field==c}.latest!!.value)
        assertEquals(8.0,series.single{it.field==d}.latest!!.value)
    }
    @Test fun unavailableAndNonFiniteAreGapsNotZeros() {
        val a=field()
        val s=J1939LiveHistory.series(listOf(batch(0,a to 0.0),batch(1000),batch(2000,a to 2.0),
            batch(3000,a to Double.NaN),batch(4000,a to 3.0))).single()
        assertEquals(listOf(0.0,null,2.0,null,3.0),s.points.map{it.value})
        assertTrue(s.points.zipWithNext().none{J1939LiveHistory.connects(it.first,it.second)})
        assertTrue(J1939LiveHistory.connects(J1939LivePoint(0,0.0),J1939LivePoint(1000,2.0)))
        assertFalse(J1939LiveHistory.connects(J1939LivePoint(0,0.0),J1939LivePoint(3000,2.0)))
        assertFalse(J1939LiveHistory.connects(J1939LivePoint(1000,0.0),J1939LivePoint(1000,2.0)))
    }
    @Test fun discreteAndUnknownUnitsDoNotCompareOrDrawAsMeasurements(){
        assertFalse(J1939LiveHistory.numericUnit("код"))
        assertFalse(J1939LiveHistory.numericUnit("№"))
        assertFalse(J1939LiveHistory.numericUnit("0/1"))
        assertFalse(J1939LiveHistory.numericUnit(""))
        assertTrue(J1939LiveHistory.numericUnit("бар"))
        val a=field(unit="код",channel="a"); val b=field(unit="код",channel="b")
        val s=J1939LiveHistory.series(listOf(batch(0,a to 1.0,b to 8.0)))
        assertEquals(listOf("a","b"),J1939LiveHistory.sorted(s,J1939LiveSort.VALUE).map{it.field.key.channel})
    }
    @Test fun valueSortGroupsUnitsAndNulls() {
        val a=field(unit="бар",channel="a",spn=5);val b=field(unit="бар",channel="b",spn=2)
        val c=field(unit="бар",channel="c",spn=1);val d=field(unit="об/мин",channel="d",spn=4)
        val s=J1939LiveHistory.series(listOf(batch(0,a to 4.0,b to 8.0,c to null,d to 500.0)))
        assertEquals(listOf("b","a","c","d"),J1939LiveHistory.sorted(s,J1939LiveSort.VALUE).map{it.field.key.channel})
        assertEquals(listOf("c","b","d","a"),J1939LiveHistory.sorted(s,J1939LiveSort.SPN).map{it.field.key.channel})
        assertEquals(listOf("a","b","c","d"),J1939LiveHistory.sorted(s,J1939LiveSort.NAME).map{it.field.key.channel})
    }
}
