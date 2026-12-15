package ru.traksos.minidiagnostic

// The web catalogue chooses the release. Mini does not infer a picture from title or query.
internal enum class MiniPublicPowerShiftSketch(private val materialId:String,private val sketchId:String,val label:String){
    A5("mercedes-actros-mp4-powershift-a5-tcm","actros-963-715-a5","A5 TCM на Y900, слева на корпусе коробки"),
    Y900("mercedes-actros-mp4-powershift-y900-positioner","actros-963-715-y900","Y900 слева на корпусе; сверху размещён A5 TCM"),
    B505("mercedes-actros-mp4-powershift-b505-oil-temperature","actros-963-715-b505","B505: средняя часть корпуса КПП слева по ходу движения");
    companion object {
        fun forExactRelease(id:String,version:String,serverSketch:Any?):MiniPublicPowerShiftSketch? =
            if(version=="r1"&&serverSketch is String)
                values().firstOrNull{it.materialId==id&&it.sketchId==serverSketch}
            else null
    }
}
