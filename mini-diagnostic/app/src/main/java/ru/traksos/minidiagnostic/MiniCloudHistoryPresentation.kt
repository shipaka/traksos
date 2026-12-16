package ru.traksos.minidiagnostic

internal enum class MiniCloudHistoryCategory(val scope:String,val title:String){
    TRUCKS("vehicleId","Мои грузовики"),
    TRAILERS("trailerId","Мои прицепы"),
    ORDERS("orderId","Мои заявки")
}
internal data class MiniHistoryChoice(val scope:String,val id:String,val label:String,val make:String="",val model:String="")

internal fun miniCloudHistoryChoices(choices:List<MiniHistoryChoice>,scope:String,query:String):List<MiniHistoryChoice> =
    choices.filter{it.scope==scope && miniSelectionMatches(it.label,query)}

internal fun miniCloudHistoryStatus(status:String):String=when(status){
    "ACTIVE"->"Активная в последнем наблюдении"
    "STORED"->"Сохранённая в последнем наблюдении"
    else->"Статус неизвестен"
}

internal fun miniCloudHistoryPage(page:Int,count:Int,size:Int=12):Int =
    page.coerceIn(0,miniReferenceLastPage(count,size))
