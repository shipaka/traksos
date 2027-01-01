package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniObservedScaniaReadTest {
    // Synthetic identity bytes. No production part serials, VIN or complete captures.
    private fun identity(size:Int,vararg fields:Pair<Int,String>):String {
        val data=ByteArray(size){32}
        fields.forEach{(offset,tag)->tag.toByteArray(Charsets.US_ASCII).copyInto(data,offset)}
        return "*90 128 "+data.joinToString(" "){(it.toInt() and 255).toString()}
    }

    @Test fun liveSignaturesAreAddressBound(){
        val profiles=listOf(
            Triple("00",identity(360,121 to "EMS S6",129 to "DC1224 ",179 to "HPI "),"DC1224 HPI"),
            Triple("00",identity(376,121 to "EMS S6",129 to "DC13103",179 to "PDE",360 to "DC13103"),"DC13103 PDE"),
            Triple("0B",identity(193,34 to "Knorr-Bremse",169 to "BMS EBS5"),"BMS EBS5"),
            Triple("17",identity(263,66 to "ICL ICL2 C"),"ICL2 C"),
            Triple("2F",identity(224,18 to "WABCO",121 to "ECAS CAN2"),"ECAS CAN2"),
            Triple("30",identity(212,18 to "WABCO",153 to "APS"),"WABCO"),
            Triple("1E",identity(130,24 to "Hella",91 to "CUV 1.00"),"Hella CUV 1.00"),
            Triple("27",identity(154,52 to "Scania CV AB",115 to "COO COO7x"),"COO7x"),
            Triple("19",identity(117,92 to " ACC ACC1\u0010"),"ACC1")
        )
        for((address,reply,suffix) in profiles){
            assertTrue(address,ScaniaS6.recordedProfile(address,reply)?.title?.endsWith(suffix)==true)
            assertNull(ScaniaS6.recordedProfile("03",reply))
            assertNull(ScaniaS6.recordedProfile(address,reply+" 0"))
        }
        assertNull(ScaniaS6.recordedProfile("19",identity(117,92 to " ACC ACC10")))
        assertNull(ScaniaS6.recordedProfile("00",identity(376,121 to "EMS S6",129 to "DC13103",179 to "PDE",360 to "DC13104")))
        assertNull(ScaniaS6.decode("*87 00"))
    }

    @Test fun acc1ShowsBeforeListAndKeepsScopedCodesOnlyAfterClose(){
        for(stop in listOf("","*608_17_FF_FF","*607")){
            var open=false
            val events=mutableListOf<String>()
            val updates=mutableListOf<MiniScanBlock>()
            val read=MiniScaniaRead.read("19",{cmd->
                if(cmd==stop)throw java.io.IOException()
                when(cmd){
                    "*203" -> if(open)"*1 2400" else "*0 2400"
                    "*200" -> "*123456"
                    "*20A" -> "*CDP+"
                    "*201" -> "*3201"
                    "*60b" -> "*128"
                    "*60bc" -> "*121"
                    "*66A_1_250_18DA19FA_18DAFA19_000_0" -> {open=true;"*256"}
                    "*608_1A_80" -> identity(117,92 to " ACC ACC1\u0010")
                    "*608_17_FF_FF" -> "*87 1 0 5 1 2 3 4 5 6 7 8"
                    "*607" -> "*1"
                    else -> error(cmd)
                }
            },{events.add(it)}){row,_->updates.add(row)}
            val first=updates.first{it.responded}
            assertEquals("Климат ACC · ACC1",first.title)
            assertEquals("ACC1 · адрес 19",first.ecuIdentity)
            assertTrue(first.codes.isEmpty())
            assertTrue("S6_19_PROFILE_MATCH" in events)
            assertTrue(updates.none{!it.complete && it.oemReference!=null})
            val row=read.blocks.single()
            assertEquals(first.title,row.title)
            assertEquals(first.ecuIdentity,row.ecuIdentity)
            assertEquals(stop.isEmpty(),row.complete)
            assertEquals(stop=="*608_17_FF_FF",row.codes.isEmpty())
            if(stop.isEmpty())assertEquals(MiniScaniaFaultReference.acc,row.oemReference)
            else assertNull(row.oemReference)
        }
    }

    @Test fun changingAddressClearsTheSignature(){
        var address=""
        val result=MiniScaniaRead.read(null,{cmd->
            when(cmd){
                "*203" -> if(address.isEmpty())"*0 2400" else "*1 2400"
                "*200" -> "*123456"
                "*20A" -> "*CDP+"
                "*201" -> "*3201"
                "*60b" -> "*128"
                "*60bc" -> "*121"
                "*608_1A_80" -> if(address=="19")identity(117,92 to " ACC ACC1\u0010") else "*255"
                "*608_17_FF_FF" -> "*87 0"
                "*607" -> {address="";"*1"}
                else -> {check(cmd.startsWith("*66A_"));address=cmd.substring(15,17);"*256"}
            }
        },{}){_,_->}
        assertEquals(27,result.blocks.size)
        assertEquals("S6_19",result.blocks.single{it.ecuIdentity!=null}.id)
        assertTrue(result.blocks.filter{it.id!="S6_19"}.none{it.responded || it.complete})
    }

    @Test fun knorrRowsKeepTheFirstIdentificationSeparateFromListCompletion(){
        val id="\nИдентификатор блока · 09 02 11 0A"
        val values=listOf(143,10,113,61,115)
        val row=miniKnorrBlocks("COMPLETE",id,false,values).single()
        assertTrue(row.listRead)
        assertEquals("09 02 11 0A",row.ecuIdentity)
        assertEquals(5,row.codes.size)
        val partial=miniKnorrBlocks("CLOSE_UNCONFIRMED",id,false,values).single()
        assertFalse(partial.listRead)
        assertEquals(row.codes,partial.codes)
        assertTrue(miniKnorrBlocks("IDENTIFIED",id,false,emptyList()).single().linkOnly)
        assertFalse(miniKnorrBlocks("EMPTY_MARKER",id,false,emptyList()).single().listRead)
        assertTrue(miniKnorrBlocks("NO_FRAME","",false,emptyList()).isEmpty())
        assertTrue(miniKnorrBlocks("COMPLETE","09 02 FF FF",false,values).isEmpty())
        assertTrue(miniKnorrBlocks("COMPLETE","09 02 11 0A serial",false,values).isEmpty())
    }

    @Test fun knorrFailedSettingClosesOnlyTheConfirmedChannel(){
        for(close in listOf("*1","*!")){
            val tx=mutableListOf<String>()
            val state=KnorrRead.read({cmd->
                tx.add(cmd)
                when(cmd){
                    "*203" -> "*0 2400"
                    "*200" -> "*123456"
                    "*20A" -> "*CDP+"
                    "*201" -> "*3201"
                    "*60b" -> "*128"
                    "*60bc" -> "*121"
                    "*66C_6E_125_0_4F0_4F1" -> "*2"
                    "*605_P_FF" -> "*255"
                    "*605_E_FA" -> "*!"
                    "*607_82" -> close
                    else -> error(cmd)
                }
            },mutableListOf())
            assertEquals(if(close=="*1")"SETUP_UNCONFIRMED" else "CLOSE_UNCONFIRMED",state)
            assertEquals(listOf("*605_E_FA","*607_82"),tx.takeLast(2))
        }
    }
}
