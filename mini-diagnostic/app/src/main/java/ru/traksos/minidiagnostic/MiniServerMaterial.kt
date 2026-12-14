package ru.traksos.minidiagnostic

// The APK carries only the protocol identity and UI limits; the repair content comes from the server.
internal data class MiniServerMaterial(
    val id:String,val version:String,val audience:String,val status:String,val figureVersion:String,
    val title:String,val warning:String,val caption:String,val path:List<String>,val notes:List<String>
){
    init {
        require(id==ID&&version==VERSION&&figureVersion==VERSION&&audience=="master"&&status=="approved")
        require(valid(title,250)&&valid(warning,1200)&&valid(caption,250))
        require(path.size==3&&path.all{valid(it,38)})
        require(notes.size==4&&notes.all{valid(it,350)})
    }
    companion object {
        const val ID="maz-dch8167-1-can-reference"
        const val VERSION="r1"
        private fun valid(value:String,max:Int)=value.isNotBlank()&&value.length<=max&&value.none{it.isISOControl()}
    }
}
