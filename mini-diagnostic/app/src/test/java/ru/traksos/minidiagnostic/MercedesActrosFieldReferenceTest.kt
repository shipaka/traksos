package ru.traksos.minidiagnostic

import org.junit.Test

class MercedesActrosFieldReferenceTest {
    private val r=MercedesActrosFieldReference
    @Test fun exactGenerationScope() {
        val e=MercedesActrosFieldReference.Edition.entries
        check(e.map{r.connector(it)}.size==5)
        check(r.connector(MercedesActrosFieldReference.Edition.MY1998)==MercedesActrosFieldReference.Connector.ROUND_14)
        check(r.connector(MercedesActrosFieldReference.Edition.MP3_MY2009)==MercedesActrosFieldReference.Connector.J1962_16)
        check(e.filter{it!=MercedesActrosFieldReference.Edition.MP2_TRAINING_2002}.all{r.contacts(it).isEmpty()})
        check(e.filter{it!=MercedesActrosFieldReference.Edition.MP3_MY2009}.all{r.modules(it).isEmpty()})
    }
    @Test fun onlyDocumentedPinsNotGenericCan() {
        val pins=r.contacts(MercedesActrosFieldReference.Edition.MP2_TRAINING_2002)
        check(pins.map{it.pin}==listOf(4,5,7,8,9,12,16))
        check(pins.none{it.pin==6||it.pin==14})
    }
    @Test fun moduleIdentifiersUniqueAndRequiredBlocksPresent() {
        val modules=r.modules(MercedesActrosFieldReference.Edition.MP3_MY2009)
        check(modules.size==24 && modules.map{it.code}.distinct().size==24)
        check(modules.map{it.code}.containsAll(listOf("MR","FR","GS","BS","GM","FM","HM","INS","PSM")))
        check(modules.all{it.observation.isNotBlank()})
    }
    @Test fun tenDistinctFieldCards() {
        check(r.cards.size==10 && r.cards.map{it.id}.distinct().size==10)
        check(r.cards.all{it.steps.size==3||it.steps.size==4})
    }
}
