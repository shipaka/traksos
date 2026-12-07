package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniRasterImageTest {
    @Test fun smallTilesUseSubsampledImages(){
        assertEquals(4,miniBitmapSampleSize(1600,1200,256,256))
        assertEquals(2,miniBitmapSampleSize(1600,1200,512,512))
        assertEquals(1,miniBitmapSampleSize(1600,1200,900,900))
    }

    @Test fun preserveAspectAndDoNotUpsample(){
        assertEquals(1,miniBitmapSampleSize(100,50,400,200))
        assertEquals(2,miniBitmapSampleSize(2048,512,256,256))
        assertEquals(1,miniBitmapSampleSize(0,512,100,100))
        assertEquals(1,miniBitmapSampleSize(2048,512,0,100))
    }

    @Test fun nearbyLayoutSizesReuseBuckets(){
        assertEquals(0,miniImageBucket(0))
        assertEquals(64,miniImageBucket(1))
        assertEquals(128,miniImageBucket(65))
        assertEquals(256,miniImageBucket(200))
        assertEquals(256,miniImageBucket(240))
        assertEquals(512,miniImageBucket(257))
    }
}
