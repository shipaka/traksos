package ru.traksos.minidiagnostic

import android.content.res.Resources
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.IntSize
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// All callers use bundled drawable-nodpi raster images. No remote downloads,
// substitutions, changes to original artwork or manual recycling of live bitmaps.
internal fun miniBitmapSampleSize(width:Int,height:Int,targetWidth:Int,targetHeight:Int):Int{
    if(width<=0||height<=0||targetWidth<=0||targetHeight<=0)return 1
    var sample=1
    while(sample<=Int.MAX_VALUE/2 && width/(sample*2)>=targetWidth && height/(sample*2)>=targetHeight)
        sample*=2
    return sample
}

internal fun miniImageBucket(pixels:Int):Int {
    if(pixels<=0)return 0
    var bucket=64
    while(bucket<pixels && bucket<=Int.MAX_VALUE/2)bucket*=2
    return bucket.coerceAtLeast(pixels)
}

private object MiniRasterCache {
    private data class Key(val resource:Int,val sample:Int)
    private val cache=object:LruCache<Key,Bitmap>(16*1024*1024){
        override fun sizeOf(key:Key,value:Bitmap):Int=value.allocationByteCount
    }
    private val bounds=mutableMapOf<Int,IntSize>()
    @Synchronized fun load(resources:Resources,resource:Int,target:IntSize):Bitmap?{
        val size=bounds[resource]?:BitmapFactory.Options().apply{
            inJustDecodeBounds=true;inScaled=false
            BitmapFactory.decodeResource(resources,resource,this)
        }.let{IntSize(it.outWidth,it.outHeight)}.also{bounds[resource]=it}
        val sample=miniBitmapSampleSize(size.width,size.height,target.width,target.height)
        val key=Key(resource,sample)
        return cache.get(key)?:BitmapFactory.decodeResource(resources,resource,
            BitmapFactory.Options().apply{inScaled=false;inSampleSize=sample})
            ?.also{cache.put(key,it)}
    }
}

@Composable
internal fun MiniRasterImage(resource:Int,description:String?,modifier:Modifier=Modifier,
    contentScale:ContentScale=ContentScale.Fit,filterQuality:FilterQuality=FilterQuality.Medium,
    fallback:@Composable ()->Unit={}){
    val resources=LocalContext.current.resources
    var measured by remember{mutableStateOf(IntSize.Zero)}
    val target=IntSize(miniImageBucket(measured.width),miniImageBucket(measured.height))
    var bitmap by remember(resource,resources){mutableStateOf<Bitmap?>(null)}
    LaunchedEffect(resource,resources,target){
        if(target.width>0&&target.height>0){
            bitmap=withContext(Dispatchers.IO){
                try{MiniRasterCache.load(resources,resource,target)}
                catch(_:Resources.NotFoundException){null}
                catch(_:IllegalArgumentException){null}
            }
        }
    }
    Box(modifier.onSizeChanged{measured=it}){
        val loaded=bitmap
        if(loaded!=null){
            val image=remember(loaded){loaded.asImageBitmap()}
            Image(image,description,Modifier.fillMaxSize(),contentScale=contentScale,filterQuality=filterQuality)
        }else fallback()
    }
}
