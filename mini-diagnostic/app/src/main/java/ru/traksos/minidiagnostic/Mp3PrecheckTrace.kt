package ru.traksos.minidiagnostic

/** Passive evidence for one device only. Never infer a session close from a list. */
internal class Mp3PrecheckTrace {
    private class Plan(val profile:AddressedFaultProfile) {
        val check=AddressedPrecheck.forProfile(profile)
        val sequence=check.commands+listOf(profile.opening,"*203",profile.request)
    }
    private companion object {
        val starts=AddressedFaultProfile.entries.filterNot{it.archiveOnly}.map { Plan(it) }.associateBy { it.check.opening }
    }
    private var plan:Plan?=null
    private var first=0
    private var step=0
    private var expectTx=true
    private var lastTx=0
    private var lastFrame=0
    private var lastTime=0L
    private var echo:String?=null

    private fun reset() {
        plan=null
        echo=null
        step=0
        expectTx=true
    }

    fun line(tx:Boolean,text:String,frame:Int,us:Long):String? {
        if(plan!=null && (frame<=lastFrame || us<lastTime || tx!=expectTx)) {
            reset()
            return null
        }
        lastFrame=frame
        lastTime=us
        if(tx) {
            if(plan?.sequence?.get(step)!=text) {
                reset()
                plan=starts[text] ?: return null
                first=frame
            }
            lastTx=frame
            expectTx=false
            return null
        }
        val p=plan ?: return null
        val check=p.check
        val last=p.sequence.lastIndex
        val valid=when(step) {
            0,last-2 -> text=="*2"
            in 1..check.copies -> check.accepts(text) && (echo==null || echo==text) &&
                (p.profile.fieldRequest==null || check.identity(text)!=null)
            check.copies+1 -> text=="*1"
            last -> p.profile.summary(text)!=null
            else -> Mp3AdapterStatus.parse(text+"\r")?.let {
                it.centivolts>0 && it.busy==(step==last-1)
            }==true
        }
        if(!valid || step==last) {
            val result=when {
                valid -> "Предварительный опрос и первый список · TX $first → TX $lastTx · RX $frame"
                text=="*!" && step in 1..check.copies -> "Открытие подтверждено, отказ на опросе №$step · TX $first → RX $frame"
                text=="*!" && step==last -> "Опрос завершён, отказ на запросе списка · TX $first → RX $frame"
                else -> null
            }
            reset()
            return result?.let { p.profile.label+"\n"+it }
        }
        if(step==1 && check.copies>1)echo=text
        step++
        expectTx=true
        return null
    }
}
