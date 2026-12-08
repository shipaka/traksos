package ru.traksos.minidiagnostic

internal data class MiniJournalCapacity(val sessions:Float,val storage:Float){
    val nearLimit:Boolean get()=sessions>=0.9f||storage>=0.9f
    val full:Boolean get()=sessions>=1f||storage>=1f
}

internal fun miniJournalCapacity(files:Int,bytes:Long)=MiniJournalCapacity(
    (files.toFloat()/AutocomLocalJournal.MAX_SESSIONS).coerceIn(0f,1f),
    (bytes.toFloat()/AutocomLocalJournal.MAX_TOTAL_BYTES).coerceIn(0f,1f)
)
