package ru.traksos.minidiagnostic

import org.junit.Test

class MiniUdsProfileCheckTest {
    @Test fun recordedOpeningIsNotProofAcrossBrands(){
        val rows=MiniProfileIndex.rows.filter(MiniUdsProfileCheck::accepts)
        check(rows.size==70 && rows.map{it.key}.distinct().size==31)
        val frame=rows.first{it.key=="18DAF210" && it.opening.isNotBlank()}.opening
        val matches=MiniUdsProfileCheck.candidates(frame)
        check(matches.any{it.make=="Renault Trucks" && it.opening.isEmpty()})
        check(matches.count{it.opening==frame}==4)
        check(MiniUdsProfileCheck.candidates(frame.replace("_500_","_250_")).isEmpty())
        check(MiniUdsProfileCheck.candidates(frame.replace("18DA10F2","18DA28F2")).isEmpty())
    }
    @Test fun statusAndTruncation(){
        val found=checkNotNull(MiniUdsProfileCheck.decode("59 02 FF 00 04 AB 09 45 63 00 04"))
        check(found.size==2 && found.first().startsWith("0004AB") && found.last().contains("ожидает"))
        check(MiniUdsProfileCheck.decode("59 02 04")?.isEmpty()==true)
        for(bad in listOf("59 02 04 45 63 00 08","59 02 FF 00 04 AB","59 02 00","7F 19 11",
            "59 02 FF 00 00 10 01 00 00 10 02"))check(MiniUdsProfileCheck.decode(bad)==null)
    }
}
