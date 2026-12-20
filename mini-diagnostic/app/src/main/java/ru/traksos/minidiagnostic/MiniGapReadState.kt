package ru.traksos.minidiagnostic

// Distinguish a successful empty read from inaccessible/corrupt storage.
// Neither presentation nor export should convert a failed read into zero cases.
internal sealed interface MiniGapReadState {
    data object Loading:MiniGapReadState
    data object Unavailable:MiniGapReadState
    data class Ready(val rows:List<MiniGapEntry>):MiniGapReadState

    val canEdit:Boolean get()=this is Ready
    fun summary():String=when(this){
        Loading -> "Чтение журнала…"
        Unavailable -> "Журнал недоступен. Число записей неизвестно. Изменения заблокированы."
        is Ready -> "Журнал: "+rows.size+" / "+MiniGapQueue.LIMIT+" · все типы ТС"
    }
    fun exportText():String=when(this){
        Loading -> "READ_NOT_ATTEMPTED"
        Unavailable -> "READ_FAILED"
        is Ready -> if(rows.isEmpty())"NO_RECORDS" else rows.joinToString("\n"){it.toString()}
    }
    companion object{
        fun capture(read:()->List<MiniGapEntry>):MiniGapReadState=try{
            Ready(read().toList())
        }catch(_:Exception){Unavailable}
    }
}
