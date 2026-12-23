package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class TrailerLinkReviewTest {
    private fun attempt(stop:Int,reply:String="*2",reject:Boolean=false):String{
        val replies=listOf("*0 2400","*CDP+","*123","*3201","*128","*121",
            "*0 2400","*123","*3201","*128","*121","*256",reply,"*1","*0 2400")
        var count=0
        val review=TrailerLinkReview()
        val state=runCatching {
            review.run { cmd ->
                val i=count++
                if(i==stop){
                    if(!reject)error("disconnect")
                    "*!"
                }else replies[i]
            }
        }
        assertEquals(stop+1,count)
        if(reject)assertEquals("CLOSE_UNCONFIRMED",state.getOrThrow())
        else assertTrue(state.isFailure)
        return review.interrupted()
    }
    @Test fun distinguishesTransportAndTeardown(){
        assertTrue("проверка адаптера" in attempt(1))
        assertTrue("настройки канала" in attempt(11))
        assertTrue("Ожидание" in attempt(12))
        for(reject in listOf(false,true)){
            val close=attempt(13,reject=reject)
            assertTrue("*2" in close && "Закрытие канала" in close)
            val idle=attempt(14,reject=reject)
            assertTrue("*2" in idle && "Готовность" in idle)
        }
    }
    @Test fun transportResultSurvivesOnlyAfterCompleteReply(){
        assertTrue("35 секунд" in attempt(13,""))
        assertTrue("отказ" in attempt(14,"*!"))
        assertFalse("*2" in attempt(12))
        assertFalse("*2" in attempt(13,"*256"))
    }
}
