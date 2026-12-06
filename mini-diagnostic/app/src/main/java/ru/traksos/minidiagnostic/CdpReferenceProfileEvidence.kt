package ru.traksos.minidiagnostic

// Offline comparison of user-recorded evidence, not authentication or live authorization.
// USB IDs, advertised Bluetooth names and firmware alone cannot identify a PCB.
internal data class CdpReferenceProfile(
    val pcbRevision:String,
    val firmware:String,
    val transport:BenchCaptureTransport,
    val cable:String,
    val route:AutocomRecordedRoute,
    val ecuPart:String,
    val ecuSoftware:String,
    val protocol:AutocomRecordedFormat
) {
    fun complete():Boolean = listOf(pcbRevision,firmware,cable,ecuPart,ecuSoftware).all {
        it.isNotBlank() && it.length<=128 && it.none(Char::isISOControl) &&
            it.trim().uppercase(java.util.Locale.ROOT) !in setOf("UNKNOWN","UNVERIFIED","N/A","?","НЕИЗВЕСТНО")
    } && transport!=BenchCaptureTransport.UNKNOWN &&
        route !in setOf(AutocomRecordedRoute.TRUCK_UNKNOWN,AutocomRecordedRoute.TRAILER_UNKNOWN) &&
        protocol!=AutocomRecordedFormat.UNKNOWN && protocol in AutocomRecordedRouter.formats(route)
}

internal enum class CdpReferenceResult { INCOMPLETE, DIFFERENT_PROFILE, INSUFFICIENT_CAPTURE, MATCHING_RECORDED_PROFILE }
internal data class CdpReferenceCapture(val profile:CdpReferenceProfile,
    val completeInitialization:Boolean,val associatedFullReply:Boolean,
    val independentBusObservation:Boolean,val referenceReportCompared:Boolean,
    val teardownObserved:Boolean) {
    fun complete():Boolean = completeInitialization && associatedFullReply &&
        independentBusObservation && referenceReportCompared && teardownObserved
}

internal object CdpReferenceProfileEvidence {
    fun compare(candidate:CdpReferenceProfile,recorded:CdpReferenceCapture):CdpReferenceResult {
        if(!candidate.complete()||!recorded.profile.complete())return CdpReferenceResult.INCOMPLETE
        if(candidate!=recorded.profile)return CdpReferenceResult.DIFFERENT_PROFILE
        if(!recorded.complete())return CdpReferenceResult.INSUFFICIENT_CAPTURE
        return CdpReferenceResult.MATCHING_RECORDED_PROFILE
    }
}
