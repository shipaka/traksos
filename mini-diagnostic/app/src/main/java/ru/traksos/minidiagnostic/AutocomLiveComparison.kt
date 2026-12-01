package ru.traksos.minidiagnostic

// In-memory only; a successful bench probe is not authenticated ECU evidence.
object AutocomLiveComparison {
    fun complete(observations:List<BenchMetaObservation>):BenchCaptureReview? {
        if(observations.map{it.key}!=listOf(BenchMetaKey.DEVICE,BenchMetaKey.SERIAL,BenchMetaKey.FIRMWARE,BenchMetaKey.VOLTAGE))return null
        for(o in observations){
            val frame=if(o.prefix==null)"*"+o.value else "*"+o.prefix+" "+o.value
            if(AutocomBenchCapture.parseObservation(o.key,frame)!=o)return null
        }
        return BenchCaptureReview(BenchCaptureTransport.BLUETOOTH,observations.toList(),emptyList(),0,false)
    }
}
