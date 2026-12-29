package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniJ1939NameIndexTest {
    private val index=MiniJ1939NameIndex
    private fun read(input:String)=TruckOfflineReview.decode(TruckOfflineProtocol.CAN_CAPTURE,input.trimIndent())
    private fun hex(text:String)=text.toByteArray(Charsets.US_ASCII).joinToString(" "){ "%02X".format(it.toInt()) }

    @Test fun elevenBitCodesAndHoles() {
        var count=0
        for(id in 0..2047) {
            val b=byteArrayOf(1,0,((id shl 5) or 31).toByte(),(id ushr 3).toByte(),0,9,0,0x10)
            val n=checkNotNull(TruckJ1939Inventory.decodeName(b))
            assertEquals(id,n.manufacturerCode)
            if(!index.manufacturer(id).isNullOrBlank()) count++
        }
        assertEquals(1648,count)
        for(n in listOf(-1,0,64,76,228,2047,2048)) assertNull(index.manufacturer(n))
        assertEquals("Scania",index.manufacturer(68))
        assertEquals("MAN Nutzfahrzeuge AG",index.manufacturer(65))
        assertEquals("Wabco",index.manufacturer(62))
        assertEquals("Meritor Wabco",index.manufacturer(54))
        assertEquals("FOTON",index.manufacturer(878))
        assertTrue(index.manufacturer(702)!!.contains("Weichai Power"))
        assertTrue(index.manufacturer(1536)!!.contains("Tatra"))
    }

    @Test fun manufacturerSearchUsesExactNumbersAndKeepsAmbiguousBrands() {
        assertEquals(index.search("068"),index.search("0x044"))
        assertEquals("68 · 0x044 · Scania",index.search("0x44").single())
        assertTrue(index.search("Knorr Bremse").any{it.startsWith("90 ·")})
        assertTrue(index.search("volvo").map{it.substringBefore(" ·")}.containsAll(listOf("60","61")))
        for(s in listOf("0","0x040","0x800","x","0xgg","", "x".repeat(81)))
            assertTrue(index.search(s).isEmpty())
    }

    @Test fun sameFunctionCanMeanDifferentControllers() {
        val n=TruckJ1939Name(68,129,0,0,0,0,0,false)
        assertTrue(index.function(n)!!.contains("диагностический"))
        assertEquals("дверной модуль",index.function(n.copy(industryGroup=1)))
        assertTrue(index.function(n.copy(industryGroup=1,vehicleSystem=1))!!.contains("седельного"))
        assertNull(index.function(n.copy(industryGroup=1,vehicleSystem=2)))
        assertNull(index.function(n.copy(industryGroup=2)))
        assertNull(index.function(n.copy(function=255)))
        assertEquals(73,(0..127).count { index.function(n.copy(function=it))!=null })
        assertEquals("управление тормозной системой",index.function(n.copy(function=9)))
    }

    @Test fun manualAddressClaimAndInventoryOmitUniqueNumber() {
        val name="11 22 83 08 00 09 00 10"
        val main=MiniIdentityPanelData.parse(1,"11","60928",name)
        val inv=TruckJ1939Inventory.review("0 18EEFF0B $name")
        val claim=read("0 18EEFF0B $name\n1 18FECA0B 00 FF 9D 00 03 01 FF FF")
        for(text in listOf(main,inv.details.joinToString(),claim.details.joinToString(),claim.networkDetails.first())){
            assertTrue(text,text.contains("Scania"))
            assertTrue(text,text.contains("управление тормозной системой"))
            assertFalse(text.contains("11 22 83"))
        }
        assertFalse(MiniIdentityPanelData.parse(1,"254","60928",name).contains("Scania"))
        assertFalse(MiniIdentityPanelData.parse(1,"11","60928",name.replace("09 00","09 01")).contains("Scania"))
    }

    @Test fun nameAndRequestAreDifferentAndConflictSuppressesLabels() {
        val a="0 18EEFF0B 01 00 80 08 00 09 00 10"
        val snap="5 18FDB70B 07 6E 00 03 02 40 1F 7D"
        val r=read("0 18EAFFF9 00 EE 00\n$a\n$snap")
        assertTrue(r.networkDetails.first().contains("запрос J1939 NAME"))
        assertTrue(r.networkDetails.last().contains("Scania"))
        assertEquals(TruckReviewOutcome.NO_OBSERVATION,r.outcome)
        val other=read("$a\n"+snap.replace("18FDB70B","18FDB700"))
        assertFalse(other.networkDetails.last().contains("Scania"))
        for(b in listOf(a.replace("0B 01","0B 02"),a.replace("FF0B","FF03"),a.replace("FF0B","FFFE"))) {
            val conflict=read("$a\n$b\n$snap")
            assertEquals(TruckReviewOutcome.PARTIAL,conflict.outcome)
            assertFalse(conflict.networkDetails.any{it.contains("Scania")})
        }
    }

    @Test fun componentMustMatchTheRightAddressAndField() {
        fun hint(sa:Int,make:String,model:String)=index.component(sa,arrayOf(make,model))
        assertTrue(hint(3,"ALLSN","MD3060").contains("Allison MD3060"))
        assertTrue(hint(3,"ALLSN","").contains("Allison"))
        assertTrue(hint(3,"ALLSN","A".repeat(51)).isEmpty())
        assertTrue(hint(5,"ALLSN","MD3060").isEmpty())
        assertTrue(hint(3,"","ALLSN").isEmpty())
        assertTrue(hint(5,"","RNDML").contains("селектор"))
        assertTrue(hint(5,"","RNDML-X123").contains("селектор"))
        for(s in listOf("RNDML-","RNDMLX","RNDML-X123Y","XRNDML","rndml")) assertTrue(hint(5,"",s).isEmpty())
        assertTrue(hint(3,"","RNDML").isEmpty())
        assertTrue(hint(0,"","RNDML").isEmpty())
    }

    @Test fun cdpIdentityUsesExistingReplyAndDoesNotExposePrivateFields() {
        val first="03 "+hex("ALLSN*MD3060*PRIVATE*UNIT*")
        val second="05 "+hex("ABC*RNDML-X123*PRIVATE*UNIT*")
        val group=checkNotNull(CdpJ1939Identity.group(65259,"$first & $second",setOf(3)))
        assertTrue(group.bySource.getValue(3).contains("Allison MD3060"))
        assertFalse(group.bySource.containsKey(5))
        assertTrue(group.outsideDm1.getValue(5).contains("селектор"))
        assertFalse(group.toString().contains("PRIVATE"))
        assertFalse(group.toString().contains("UNIT"))
        assertNull(CdpJ1939Identity.group(65259,"$first & $first",setOf(3)))
        val masked=MiniIdentityPanelData.parse(1,"3","65259",hex("OTHER*X*ALLSN*MD3060*"))
        assertFalse(masked.contains("Allison"))
        assertFalse(masked.contains("MD3060"))
    }

    @Test fun componentInBamNeedsCompletePayloadAndNeverCountsAsFault() {
        val text="""
            0 18EAFFF9 EB FE 00
            1 18ECFF03 20 0F 00 03 FF EB FE 00
            2 18EBFF03 01 41 4C 4C 53 4E 2A 4D
            3 18EBFF03 02 44 33 30 36 30 2A 2A
            4 18EBFF03 03 2A FF FF FF FF FF FF
        """.trimIndent()
        val r=read(text)
        assertEquals(TruckReviewOutcome.NO_OBSERVATION,r.outcome)
        assertEquals(0,r.unknownCount)
        assertEquals(2,r.networkDetails.size)
        assertTrue(r.networkDetails.first().contains("запрос J1939 CI"))
        assertTrue(r.networkDetails.last().contains("Allison MD3060"))
        assertTrue(read(text.substringBeforeLast("\n")).networkDetails.last().contains("END_OF_CAPTURE"))
        assertFalse(read(text.replace("FF03","FF00")).networkDetails.last().contains("Allison"))
    }
}
