package ru.traksos.minidiagnostic

/** Optional, manually selected annotation. No ECU identification or diagnostic
 * admission follows from an engine badge, nor from these research examples. */
internal enum class MiniScaniaEngineVariant(val title:String) {
    AUTO("Авто / неизвестен"),
    DC1224_HPI("DC1224 · HPI"),
    DC13103_PDE("DC13103 · PDE"),
    OTHER("Другой двигатель")
}

internal data class MiniScaniaEngineContext(val vehicle:MiniSelectedRead,val alias:String,
    val blockId:String,val sessionEpoch:Long)

internal data class MiniScaniaEngineAnnotation(val context:MiniScaniaEngineContext,
    val variant:MiniScaniaEngineVariant)

internal object MiniScaniaEngineChoice {
    // These are independently observed engine identifications from field captures;
    // they are NOT a compatibility list for a selected model or year.
    val options=MiniScaniaEngineVariant.entries.toList()
    fun context(vehicle:MiniSelectedRead,alias:String,row:MiniScanBlock?,epoch:Long):MiniScaniaEngineContext? =
        if(MiniScaniaRead.supported(vehicle) && row?.id=="S6_00" && row.responded && !row.refused && !row.linkOnly)
            MiniScaniaEngineContext(vehicle,alias,row.id,epoch) else null
    fun selected(context:MiniScaniaEngineContext,annotation:MiniScaniaEngineAnnotation?):MiniScaniaEngineVariant =
        annotation?.takeIf{it.context==context}?.variant ?: MiniScaniaEngineVariant.AUTO
}
