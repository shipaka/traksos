package ru.traksos.minidiagnostic

import org.junit.Test

class UdsReadCorrelationTest {
    private val response="18DA55AA"
    private val request="18DAAA55"
    private val read="0 $request 03 19 02 08"
    private val list="10 $response 07 59 02 FF 12 34 56 08"
    private fun review(vararg rows:String,ids:String=response)=TruckIsoTpCapture.review(rows.joinToString("\n"),ids)
    private fun pairs(r:AutocomRecordedResult)=r.details.filter{"Наблюдаемая пара UDS" in it}

    @Test fun exactListAndCountKeepFilterAndObservedTiming(){
        val r=review(read,list,"20 $request 03 19 01 08","30 $response 06 59 01 FF 01 00 01")
        check(pairs(r).size==2)
        check(pairs(r)[0].contains("19 02 · маска 08 · записей 1 · интервал 10 мс"))
        check(pairs(r)[1].contains("19 01 · маска 08 · количество 1"))
        check(r.outcome==AutocomRecordedOutcome.PARTIAL) // count is not a DTC list
    }

    @Test fun noGuessedOrMalformedRequestAssociation(){
        for(row in listOf("0 $request 02 19 02","0 $request 03 19 01 08",
            "0 1CDAAA55 03 19 02 08","0 18DBAA55 03 19 02 08","0 $request 03 19 02 01")){
            check(pairs(review(row,list)).isEmpty()){row}
        }
        check(pairs(review("0 7E0 03 19 02 08","10 7E8 07 59 02 FF 12 34 56 08",ids="7E8")).isEmpty())
        check(pairs(review(list)).isEmpty())
        check(pairs(review(read,list.replace("10 ","10000 "))).isEmpty())
        check(pairs(review(read,list.replace("10 ","0 "))).isEmpty())
    }

    @Test fun pendingAndMultiframePreserveOneRequest(){
        val r=review(read,"1 $response 03 7F 19 78","2 $response 10 0B 59 02 FF 12 34 56",
            "3 $request 30 00 00","4 $response 21 08 22 33 44 08")
        check(pairs(r).single().contains("записей 2 · интервал 4 мс · промежуточных 1"))
        check(r.outcome==AutocomRecordedOutcome.PARTIAL)
        val negative=review(read,"1 $response 03 7F 19 31")
        check(pairs(negative).single().contains("NRC 31"))
    }

    @Test fun repeatedOverlappingOrBrokenExchangeNeverMatches(){
        check(pairs(review(read,"1 $request 03 19 02 08",list)).isEmpty())
        check(pairs(review(read,"1 $request 02 22 F1",list)).isEmpty())
        check(pairs(review(read,"1 $response 10 0B 59 02 FF 12 34 56",
            "2 $response 22 08 22 33 44 08",list)).isEmpty())
        check(pairs(review(read,list,"11 $response 07 59 02 FF 12 34 56 08")).size==1)
    }

    @Test fun independentAddressesAndEmptyFilterRemainSeparate(){
        val other="18DA66AA"
        val r=review(read,"1 18DAAA66 03 19 02 04","2 $other 03 59 02 FF",list,ids="$response,$other")
        check(pairs(r).size==2)
        check(pairs(r)[0].contains("CAN $other")&&pairs(r)[0].contains("маска 04 · записей 0"))
        check(pairs(r)[1].contains("CAN $response")&&pairs(r)[1].contains("маска 08 · записей 1"))
        check(r.outcome==AutocomRecordedOutcome.DECODED)
    }
}
