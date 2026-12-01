package ru.traksos.minidiagnostic

// Existing metadata commands only; no I/O, authorization, relay or ECU access.
// USB and Bluetooth metadata can be compared only for fields actually observed.
object AutocomMetadataPlan {
    fun keys(identityOnly:Boolean):List<BenchMetaKey> =
        if(identityOnly)listOf(BenchMetaKey.DEVICE)
        else listOf(BenchMetaKey.DEVICE,BenchMetaKey.SERIAL,BenchMetaKey.FIRMWARE,BenchMetaKey.VOLTAGE)

    fun conflicts(baseline:BenchCaptureReview?,received:BenchMetaObservation):Boolean {
        if(baseline==null)return false
        if(baseline.transport!=BenchCaptureTransport.USB||baseline.rejected||baseline.issues.isNotEmpty()||baseline.ignored!=0)return true
        // Supply voltage changes across captures; never use it for identity.
        if(received.key==BenchMetaKey.VOLTAGE)return false
        val matching=baseline.observations.filter{it.key==received.key}
        return matching.size!=1||matching.single().value!=received.value
    }
}
