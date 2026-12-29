package ru.traksos.minidiagnostic

import org.junit.Test

class MiniOemReadDetailsTest {
    @Test fun scaniaRecorded(){
        val rows=miniOemEntries(listOf(MiniDriverStep.Scania))
        check(rows.size==27 && rows.map{it.address}.distinct().size==27)
        val engine=rows.single{it.address=="00"}
        check(engine.matches("18DA00FA") && engine.matches("18DAFA00"))
        check(engine.codes("*87 1 16 10 231 1 32 9 10 12 88 41")==listOf("Код 4106"))
        check(engine.codes("*87 1")==null)
        check(rows.single{it.address=="0B"}.matches("0x0B"))
        check(rows.all{it.request=="*608_17_FF_FF"})
    }
    @Test fun actrosRecorded(){
        val profiles=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013).withActrosScan().addressedProfiles()
        val rows=miniOemEntries(profiles.map{MiniDriverStep.Address(it)})
        check(rows.size==16 && rows.count{it.request!=null}==14)
        check(rows.none{it.address in setOf("1A","32")})
        check(rows.filter{it.request==null}.all{it.codes("*88 0")==null})
        check(rows.single{it.address=="13"}.codes("*88 0")==emptyList<String>())
    }
}
