package ru.traksos.minidiagnostic

import java.io.File
import java.util.Base64
import org.junit.Assert.*
import org.junit.Test

// Developer-side comparison against the real compiled lookup. Not shipped in APK.
internal enum class ProposalComparison { NEW_CANDIDATE, EXACT_DUPLICATE, EXISTING_CONFLICT, PARTIAL_COMPATIBLE, PARTIAL_CONFLICT }
internal object DisplayProposalComparison {
    fun compare(edition:DisplayReferenceEdition,code:String,component:String,condition:String):ProposalComparison{
        val existing=DisplayReferenceLookup.find(edition,code)?:return ProposalComparison.NEW_CANDIDATE
        val componentMatches=existing.component==null||existing.component==component
        val conditionMatches=existing.condition==null||existing.condition==condition
        if(existing.exactPair)return if(existing.component==component&&existing.condition==condition)
            ProposalComparison.EXACT_DUPLICATE else ProposalComparison.EXISTING_CONFLICT
        return if(componentMatches&&conditionMatches)ProposalComparison.PARTIAL_COMPATIBLE
            else ProposalComparison.PARTIAL_CONFLICT
    }
}
class DisplayProposalReviewTest {
    @Test fun comparisonUsesExistingExactAndPartialReferences(){
        val e=DisplayReferenceEdition.VIE_101
        val existing=DisplayReferenceLookup.find(e,"5/5")!!
        assertEquals(ProposalComparison.EXACT_DUPLICATE,DisplayProposalComparison.compare(e,"5/5",existing.component!!,existing.condition!!))
        assertEquals(ProposalComparison.EXISTING_CONFLICT,DisplayProposalComparison.compare(e,"5/5","different",existing.condition!!))
        assertEquals(ProposalComparison.NEW_CANDIDATE,DisplayProposalComparison.compare(e,"999/99","candidate","candidate condition"))
        val partial=DisplayReferenceLookup.find(DisplayReferenceEdition.WABCO_E,"003/05")!!
        assertFalse(partial.exactPair)
        assertEquals(ProposalComparison.PARTIAL_COMPATIBLE,DisplayProposalComparison.compare(DisplayReferenceEdition.WABCO_E,"003/05",
            partial.component?:"candidate",partial.condition?:"candidate condition"))
    }
    @Test fun reviewExternalProposalsWhenRequested(){
        val input=System.getenv("TRAKSOS_DISPLAY_PROPOSAL_INPUT")?:return
        val output=System.getenv("TRAKSOS_DISPLAY_PROPOSAL_OUTPUT")?:error("Missing output")
        val rows=File(input).readLines(Charsets.UTF_8)
        require(rows.size in 1..100)
        val results=rows.mapIndexed{i,row->
            val cols=row.split('\t')
            require(cols.size==5)
            fun decode(j:Int)=String(Base64.getDecoder().decode(cols[j]),Charsets.UTF_8)
            val edition=DisplayReferenceEdition.valueOf(decode(0))
            val target=decode(1)
            require(target.isEmpty()||edition in ReferenceSelection.forTarget(target))
            val code=decode(2)
            require(MiniDisplayGapQueue.safeCode(code))
            val comparison=DisplayProposalComparison.compare(edition,code,decode(3),decode(4))
            "${i+1}\t${comparison.name}"
        }
        // Only classification, no source modification or automatic acceptance.
        File(output).writeText(results.joinToString("\n",postfix="\n"),Charsets.UTF_8)
    }
}
