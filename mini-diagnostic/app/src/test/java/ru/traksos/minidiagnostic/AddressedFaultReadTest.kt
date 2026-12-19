package ru.traksos.minidiagnostic

import org.junit.Test

class AddressedFaultReadTest {
    private class Port(val replies:List<String>,val size:Int=1):AutocomMetadataPort {
        var time=0L
        var live=true
        var pending=""
        val tx=mutableListOf<String>()
        override fun connected()=live
        override fun available()=pending.length
        override fun send(bytes:ByteArray){
            val q=bytes.toString(Charsets.US_ASCII)
            check(q.endsWith("\r") && pending.isEmpty())
            tx.add(q.dropLast(1))
            pending=replies.getOrNull(tx.lastIndex)?.plus("\r").orEmpty()
        }
        override fun receive(maxBytes:Int):ByteArray {
            val chunk=pending.take(minOf(maxBytes,size))
            pending=pending.drop(chunk.length)
            return chunk.toByteArray()
        }
        fun run(profile:AddressedFaultProfile=AddressedFaultProfile.MR,cancel:Boolean=false)=
            AddressedFaultRead.read(profile,this,{time},{time+=it;if(cancel && tx.size==4)live=false},{live},{})
    }
    private val base=listOf("*CDP+","*3201","*0 2446","*2","*1 2445")
    private val mr="*34 225 63 27 64 0 2 4 64 0 84 15 64 0 39 6 66 0 28 4 66 0 60 29 64 0 10 15 0 4 25 9 1 105"
    @Test fun recordedFirstListsWithFragmentation(){
        // USB first A1 replies, not a continuous BT recording. Close is tested separately.
        val samples=listOf(
            Triple(AddressedFaultProfile.MR,mr,"6327, 0204, 8415, 3906, 2804, 6029, 1015, 2509"),
            Triple(AddressedFaultProfile.BS,"*6 225 43 40 66 0","4340"),
            Triple(AddressedFaultProfile.MR,"*22 225 67 21 64 0 63 27 64 0 84 15 64 0 28 4 66 0 39 9 66 0","6721, 6327, 8415, 2804, 3909"),
            Triple(AddressedFaultProfile.BS,"*2 225","пустой список"),
            Triple(AddressedFaultProfile.GS,"*2 225","пустой список"),
            Triple(AddressedFaultProfile.FR,"*12 225 5 8 66 0 255 40 41 1 1 255","0508, 4041")
        )
        for((profile,reply,expected)in samples)for(size in listOf(1,2,7,256)){
            val p=Port(base+reply+"*1",size)
            val (ok,detail)=p.run(profile)
            check(ok && detail.contains(expected)){detail}
            check(p.tx==listOf("*20A","*201","*203",profile.opening,"*203",profile.request,profile.closing))
            check(p.tx.none{it.contains("_14_") || it.contains("_21_") || it.contains("_22_") || it.startsWith("*65B")})
        }
    }
    @Test fun stopBeforeRequests(){
        for((index,bad)in listOf(1 to "*3200",2 to "*1 2445",2 to "*0 6001",3 to "*!",3 to "*2 ",4 to "*0 2445",4 to "*255")){
            val p=Port(base.take(index)+bad)
            check(!p.run().first && p.tx.size==index+1)
        }
        val cancel=Port(base)
        check(!cancel.run(cancel=true).first && cancel.tx.size==4)
    }
    @Test fun unknownOrTruncatedListNeverClaimsEmpty(){
        for(bad in listOf("*255","*2 225","*6 225 1","*2 225\r*!","*34 225 256","*"+ "1".repeat(256),mr.replace("63 27","02 04"))){
            val p=Port(base+bad)
            val (ok,msg)=p.run()
            check(!ok && !msg.contains("пустой список") && p.tx.size==6)
        }
        val missing=Port(base)
        check(!missing.run().first && missing.tx.size==6)
        val negative=Port(base+"*!"+"*1")
        check(!negative.run().first && negative.tx.last()==AddressedFaultProfile.MR.closing)
        val partial=Port(base+mr)
        val r=partial.run()
        check(!r.first && r.second.contains("6327") && r.second.contains("не подтверждено"))
    }
    @Test fun journalUsesSameProfileAndReply(){
        fun hex(s:String)=s.toByteArray().joinToString(" "){it.toInt().toString(16).padStart(2,'0')}
        val log=listOf("START MODE=mp3snapshot","1 EVENT MP3_FAULTS_MR",
            "2 TX_ATTEMPT "+hex(AddressedFaultProfile.MR.request+"\r"),"3 EVENT TX_OK",
            "4 RX "+hex(mr.take(7)),"5 RX "+hex(mr.drop(7)+"\r"),"6 END SPP_CONNECTED").joinToString("\n")
        check(BluetoothReadingReview.rows(log).any{it.contains("6327")})
        check(BluetoothReadingReview.rows(log.replace("FAULTS_MR","FAULTS_BS")).none{it.contains("6327")})
    }
}
