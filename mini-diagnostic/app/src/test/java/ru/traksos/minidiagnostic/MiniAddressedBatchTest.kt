package ru.traksos.minidiagnostic

import org.junit.Test

class MiniAddressedBatchTest {
    private val selection=MiniSelectedRead.exact(AddressedVehicle.ACTROS_MP3_2013)
    private val ok=MiniBenchResult(MiniBenchOutcome.SPP_CONNECTED,"ok")
    @Test fun allSevenReadProfilesInSeparateSteps(){
        var batch=checkNotNull(MiniAddressedBatch.start(selection,false))
        val seen=mutableListOf<AddressedFaultProfile>()
        while(true){
            seen.add(batch.current)
            val finished=batch.finish(ok,true)
            batch=finished.next?:break
        }
        check(seen==selection.addressedProfiles().filter{it.canReadList})
        check(seen.size==7)
    }
    @Test fun neverAdvanceOnFailureOrUnconfirmedJournalOrBackground(){
        val batch=checkNotNull(MiniAddressedBatch.start(selection,true))
        for(r in listOf(MiniBenchResult(MiniBenchOutcome.FAILED,"timeout"),ok.copy(journalIssue=true),ok.copy(transportIssue=true))){
            val finished=batch.finish(r,true)
            check(finished.next==null && "Не опрашивались" in finished.report)
        }
        check(batch.finish(ok,false).next==null)
        val next=checkNotNull(batch.finish(ok,true).next)
        check(next.precheck && next.reportPrefix().contains(batch.current.label))
    }

    @Test fun closedRefusalIsNotReadButAllowsNextBlock(){
        val batch=checkNotNull(MiniAddressedBatch.start(selection,false))
        val refusal=MiniBenchResult(MiniBenchOutcome.FAILED,"refused",addressedCleanRefusal=true)
        val finished=batch.finish(refusal,true)
        check(finished.next!=null && "пропущен, адаптер свободен" in finished.report)
        check("прочитан" !in finished.report)
        check(batch.finish(refusal.copy(journalIssue=true),true).next==null)
        check(batch.finish(refusal.copy(transportIssue=true),true).next==null)
        check(batch.finish(refusal,false).next==null)
    }

    @Test fun skippedBlocksKeepTheirReasonsAndDoNotCountAsReads(){
        val replies=listOf("Ответы блока различаются","Список получен, записи не расшифрованы","Адаптер отказал при чтении списка.")
        var batch=checkNotNull(MiniAddressedBatch.start(selection,true))
        val seen=mutableListOf<AddressedFaultProfile>()
        while(true){
            seen.add(batch.current)
            val reply=MiniBenchResult(MiniBenchOutcome.FAILED,replies[(seen.size-1)%replies.size],addressedCleanRefusal=true)
            val finished=batch.finish(reply,true)
            check("прочитан" !in finished.report && "пустой список" !in finished.report)
            if(finished.next==null){
                check("Последний блок пропущен" in finished.report)
                check(replies.all{it in finished.report})
                break
            }
            batch=finished.next
        }
        check(seen==selection.addressedProfiles().filter{it.canReadList})
    }
}
