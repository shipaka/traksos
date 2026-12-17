package ru.traksos.minidiagnostic

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.work.*
import org.json.JSONObject
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

internal data class MiniPilotRelease(val versionCode:Int,val versionName:String,val path:String,val sha256:String,val signerSha256:String,val size:Long)
internal data class MiniVerifiedPilotApk(val release:MiniPilotRelease,val file:File)
internal object MiniPilotUpdate {
    const val PREFS="mini_pilot_updates_v1"
    private const val WORK="mini-pilot-update-check"
    private const val PERIODIC="mini-pilot-update-periodic"
    private const val CHANNEL="mini_pilot_release"
    private const val ID=1803
    private val digest=Regex("[0-9a-f]{64}")
    fun enabled()=BuildConfig.MINI_PILOT_BUILD && BuildConfig.MINI_API_URL.startsWith("https://")
    fun validPath(code:Int,path:String)=code>0 && path=="/downloads/mini/pilot/"+code+"/traksos-mini.apk"
    fun parse(body:JSONObject):MiniPilotRelease?{
        if(body.opt("available")!=true)return null
        val code=body.opt("versionCode") as? Int ?: error("Version")
        val name=body.optString("versionName")
        val path=body.optString("path")
        val sha=body.optString("sha256")
        val signer=body.optString("signerSha256")
        val size=body.optLong("size",-1)
        require(body.optString("channel")=="pilot" && body.optString("packageName")==BuildConfig.APPLICATION_ID)
        require(validPath(code,path)&&name.matches(Regex("[A-Za-z0-9._-]{1,48}"))&&digest.matches(sha)&&digest.matches(signer)&&size in 1L..209715200L)
        return MiniPilotRelease(code,name,path,sha,signer,size)
    }
    @Suppress("DEPRECATION")
    fun installedSigner(c:Context):String?=runCatching{
        val pm=c.packageManager
        val signatures=if(Build.VERSION.SDK_INT>=28){
            pm.getPackageInfo(c.packageName,PackageManager.GET_SIGNING_CERTIFICATES).signingInfo?.apkContentsSigners
        }else pm.getPackageInfo(c.packageName,PackageManager.GET_SIGNATURES).signatures
        val signature=signatures?.singleOrNull()?:return null
        MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).joinToString(""){ "%02x".format(it.toInt() and 255) }
    }.getOrNull()
    fun fetch():MiniPilotRelease?{
        check(enabled())
        val conn=URL(BuildConfig.MINI_API_URL+"/api/mini/pilot-release").openConnection() as HttpURLConnection
        try{
            conn.instanceFollowRedirects=false;conn.connectTimeout=10000;conn.readTimeout=10000
            if(conn.responseCode!=200)error("Unavailable")
            val body=conn.inputStream.use{stream->
                val out=java.io.ByteArrayOutputStream();val b=ByteArray(512)
                while(true){val n=stream.read(b);if(n<0)break;if(n==0||out.size()+n>4096)error("Metadata size");out.write(b,0,n)}
                JSONObject(out.toString("UTF-8"))
            }
            return parse(body)
        }finally{conn.disconnect()}
    }
    fun prefs(c:Context)=c.getSharedPreferences(PREFS,Context.MODE_PRIVATE)
    fun cached(c:Context):MiniPilotRelease?=runCatching{
        val p=prefs(c); val code=p.getInt("code",0); val path=p.getString("path","").orEmpty()
        val signer=p.getString("signer","").orEmpty()
        val name=p.getString("name","").orEmpty()
        val sha=p.getString("sha","").orEmpty()
        val size=p.getLong("size",0)
        if(!enabled()||code<=BuildConfig.VERSION_CODE||!validPath(code,path)||signer!=installedSigner(c)||!digest.matches(sha)||
            !name.matches(Regex("[A-Za-z0-9._-]{1,48}"))||size !in 1L..209715200L)null
        else MiniPilotRelease(code,name,path,sha,signer,size)
    }.getOrNull()
    @Suppress("DEPRECATION")
    private fun verifyArchive(c:Context,r:MiniPilotRelease,file:File){
        val flags=if(Build.VERSION.SDK_INT>=28)PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
        val archive=c.packageManager.getPackageArchiveInfo(file.absolutePath,flags)?:error("APK_INVALID_PACKAGE")
        val code=if(Build.VERSION.SDK_INT>=28)archive.longVersionCode else archive.versionCode.toLong()
        require(archive.packageName==c.packageName&&code==r.versionCode.toLong()){"APK_IDENTITY_MISMATCH"}
        val signatures=if(Build.VERSION.SDK_INT>=28)archive.signingInfo?.apkContentsSigners else archive.signatures
        val signature=signatures?.singleOrNull()?:error("APK_SIGNER_MISSING")
        val signer=MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).joinToString(""){"%02x".format(it.toInt() and 255)}
        require(signer==r.signerSha256&&signer==installedSigner(c)){"APK_SIGNER_MISMATCH"}
    }
    // Private temporary file, verified before any user-selected destination.
    // No silent install or REQUEST_INSTALL_PACKAGES permission.
    suspend fun downloadVerified(c:Context,r:MiniPilotRelease,onProgress:(Long)->Unit):MiniVerifiedPilotApk=withContext(Dispatchers.IO){
        require(enabled()&&r.versionCode>BuildConfig.VERSION_CODE&&validPath(r.versionCode,r.path)&&r.signerSha256==installedSigner(c))
        require(r.size in 1L..209715200L&&digest.matches(r.sha256))
        val job=currentCoroutineContext()
        // Clean orphaned temporary files after an interrupted process, never user documents.
        val cutoff=System.currentTimeMillis()-86_400_000L
        c.cacheDir.listFiles()?.filter{it.name.startsWith("verified-mini-")&&it.name.endsWith(".apk")&&it.lastModified()<cutoff}?.forEach{it.delete()}
        val file=File.createTempFile("verified-mini-",".apk",c.cacheDir)
        var valid=false
        try{
            val url=URL(BuildConfig.MINI_API_URL+r.path)
            var reported=-1L
            MiniPilotResumableDownload.download(file,r.size,r.sha256,{offset,ifRange->
                val conn=url.openConnection() as HttpURLConnection
                try{
                    conn.instanceFollowRedirects=false;conn.connectTimeout=10000;conn.readTimeout=15000
                    conn.setRequestProperty("Accept-Encoding","identity")
                    if(offset>0){
                        conn.setRequestProperty("Range","bytes=$offset-")
                        conn.setRequestProperty("If-Range",requireNotNull(ifRange))
                    }
                    val status=conn.responseCode
                    object:MiniPilotTransferResponse {
                        override val code=status
                        override val etag=conn.getHeaderField("ETag")
                        override val range=conn.getHeaderField("Content-Range")
                        override val length=conn.contentLengthLong
                        override val encoding=conn.getHeaderField("Content-Encoding")
                        override fun body()=conn.inputStream
                        override fun close()=conn.disconnect()
                    }
                }catch(e:Exception){conn.disconnect();throw e}
            },{job.ensureActive()}){n->
                val percent=n*100/r.size
                if(percent!=reported){reported=percent;onProgress(n)}
            }
            job.ensureActive()
            verifyArchive(c,r,file)
            job.ensureActive()
            valid=true
            MiniVerifiedPilotApk(r,file)
        }finally{if(!valid)file.delete()}
    }
    fun schedule(c:Context){
        if(!enabled())return
        runCatching{
            val network=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
            val m=WorkManager.getInstance(c)
            m.enqueueUniqueWork(WORK,ExistingWorkPolicy.KEEP,OneTimeWorkRequestBuilder<MiniPilotUpdateWorker>().setConstraints(network).build())
            m.enqueueUniquePeriodicWork(PERIODIC,ExistingPeriodicWorkPolicy.KEEP,PeriodicWorkRequestBuilder<MiniPilotUpdateWorker>(6,TimeUnit.HOURS).setConstraints(network).build())
        }
    }
    fun check(c:Context):Boolean{
        if(!enabled())return true
        val r=fetch()
        val p=prefs(c)
        val valid=r!=null&&r.versionCode>BuildConfig.VERSION_CODE&&r.signerSha256==installedSigner(c)
        if(!valid){
            val ok=p.edit().remove("code").remove("path").remove("name").remove("sha").remove("signer").remove("size")
                .putString("status",if(r!=null&&r.versionCode>BuildConfig.VERSION_CODE)"SIGNER_MISMATCH" else "CURRENT").commit()
            if(ok)c.getSystemService(NotificationManager::class.java).cancel(ID)
            return ok
        }
        val release=r!!
        if(!p.edit().putInt("code",release.versionCode).putString("name",release.versionName).putString("path",release.path)
            .putString("sha",release.sha256).putString("signer",release.signerSha256).putLong("size",release.size).putString("status","AVAILABLE").commit())return false
        if(p.getInt("notified",0)==release.versionCode)return true
        if(Build.VERSION.SDK_INT>=33&&c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return true
        val manager=c.getSystemService(NotificationManager::class.java)
        if(!manager.areNotificationsEnabled())return true
        if(Build.VERSION.SDK_INT>=26)manager.createNotificationChannel(NotificationChannel(CHANNEL,"Обновления Mini Diagnostic",NotificationManager.IMPORTANCE_DEFAULT))
        val intent=PendingIntent.getActivity(c,ID,Intent(c,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val builder=if(Build.VERSION.SDK_INT>=26)Notification.Builder(c,CHANNEL)else Notification.Builder(c)
        manager.notify(ID,builder.setSmallIcon(android.R.drawable.stat_sys_download_done).setContentTitle("Доступно обновление TrakSOS Mini")
            .setContentText("Версия "+release.versionName+" · откройте приложение").setContentIntent(intent).setAutoCancel(true).build())
        return p.edit().putInt("notified",release.versionCode).commit()
    }
}
class MiniPilotUpdateWorker(c:Context,p:WorkerParameters):Worker(c,p){
    override fun doWork():Result=try{if(MiniPilotUpdate.check(applicationContext))Result.success()else Result.retry()}catch(_:Exception){Result.retry()}
}
