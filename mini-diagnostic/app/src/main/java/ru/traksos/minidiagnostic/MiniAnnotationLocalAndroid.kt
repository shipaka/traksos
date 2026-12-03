package ru.traksos.minidiagnostic

import android.content.Context
import android.net.Uri
import java.io.ByteArrayOutputStream
import java.util.UUID

internal class MiniAnnotationLocalAndroidStore(context:Context):MiniDraftStore,MiniHistoryReceiptStore{
    private val c=context.applicationContext
    override fun exists()=MiniAnnotationVault.hasLocalState(c)
    override fun enroll(accountId:String)=MiniAnnotationVault.initialize(c,accountId)
    override fun read(accountId:String)=MiniAnnotationVault.read(c,accountId)
    override fun compareAndSet(accountId:String,revision:String,queue:MiniAnnotationQueueState,
        photos:Map<String,ByteArray>)=MiniAnnotationVault.compareAndSet(c,accountId,revision,queue,photos)
    override fun compareAndSetDraft(accountId:String,revision:String,queue:MiniAnnotationQueueState,
        photos:Map<String,ByteArray>,draft:MiniAnnotationDraft?)=
        MiniAnnotationVault.compareAndSetDraft(c,accountId,revision,queue,photos,draft)
    override fun compareAndSetHistory(accountId:String,revision:String,history:MiniServerAnnotationHistory)=
        MiniAnnotationVault.compareAndSetHistory(c,accountId,revision,history)
}
internal fun miniLocalCapture(context:Context,enabled:()->Boolean)=MiniAnnotationLocalCapture(
    MiniPrivateHistory.annotationLocalSessions(context.applicationContext),
    MiniAnnotationLocalAndroidStore(context),
    MiniHistoryReader{credential,report,current->MiniAnnotationTransport().readHistory(credential,report,current)},enabled)

// Called on IO dispatcher after explicit photo selection. No URI persistence,
// filesystem path inference, transcoding, EXIF rewriting or background upload.
internal object MiniLocalPhotoReader{
    private val mime=setOf("image/jpeg","image/png","image/webp")
    fun read(context:Context,uri:Uri):MiniLocalPhoto {
        require(uri.scheme=="content")
        val resolver=context.contentResolver
        val type=resolver.getType(uri)?.lowercase(java.util.Locale.ROOT)
        require(type!=null&&type in mime)
        val out=ByteArrayOutputStream()
        val buffer=ByteArray(8192)
        try{
            val stream=resolver.openInputStream(uri)?:error("photo_unavailable")
            stream.use{
                while(true){
                    val n=it.read(buffer)
                    if(n<0)break
                    require(n>0&&out.size()+n<=MiniAnnotationQueue.MAX_PHOTO_BYTES)
                    out.write(buffer,0,n)
                }
            }
            require(out.size()>=1000)
            val bytes=out.toByteArray()
            fun byte(i:Int)=bytes[i].toInt() and 255
            fun ascii(i:Int,s:String)=s.indices.all{byte(i+it)==s[it].code}
            val recognized=when(type){
                "image/jpeg"->byte(0)==255&&byte(1)==216&&byte(2)==255
                "image/png"->listOf(137,80,78,71,13,10,26,10).indices.all{
                    byte(it)==listOf(137,80,78,71,13,10,26,10)[it]}
                "image/webp"->ascii(0,"RIFF")&&ascii(8,"WEBP")
                else->false
            }
            if(!recognized){bytes.fill(0);error("photo_type_mismatch")}
            // Header recognition is not full image validation; the existing
            // server ingress still validates untrusted image contents.
            return MiniLocalPhoto(UUID.randomUUID().toString(),type,bytes)
        }finally{buffer.fill(0)}
    }
}
