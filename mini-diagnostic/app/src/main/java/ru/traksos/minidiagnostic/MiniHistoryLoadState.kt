package ru.traksos.minidiagnostic

/** Local-history load state is scoped to the journal revision and selected file.
 * Changing either starts fresh; retry stays in the same scope. */
internal data class MiniHistoryLoadState(
    val revision:Long,val fileKey:String?,val attempt:Int=0,val error:Boolean=false
){
    fun forTarget(revision:Long,fileKey:String?):MiniHistoryLoadState =
        if(this.revision==revision && this.fileKey==fileKey)this
        else MiniHistoryLoadState(revision,fileKey)

    fun failed():MiniHistoryLoadState=copy(error=true)
    fun retry():MiniHistoryLoadState=copy(attempt=attempt+1,error=false)
}
