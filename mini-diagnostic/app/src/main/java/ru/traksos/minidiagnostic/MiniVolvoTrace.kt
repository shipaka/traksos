package ru.traksos.minidiagnostic

import java.io.DataInputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Bluetooth HCI H4 with pseudo-header, little-endian pcapng. Only complete
 * single-frame RFCOMM messages. Never join separate handles or ACL fragments. */
internal object MiniVolvoTrace {
    fun note(v:MiniProfileIndex.Variant):String? {
        if(!MiniUdsProfileCheck.accepts(v))return null
        val count=when(v.key){
            "18DAF210"->2
            "18DAF228"->4
            else->return "В проверенной записи нет открытия по этому адресу."
        }
        val origin=if(v.make=="Volvo" && v.opening.isNotBlank())"Совпало открытие Volvo."
            else "Только совпадение адресов с Volvo. Для Renault открытие не проверено."
        return "$origin Попыток по адресу · $count. Во всех ответ *255, затем *607 → *1. Данные ЭБУ и список ошибок не получены."
    }

    private fun ByteArray.u(i:Int)=this[i].toInt() and 255
    private fun ByteArray.word(i:Int)=u(i)+256*u(i+1)
    private fun ByteArray.int(i:Int)=ByteBuffer.wrap(this,i,4).order(ByteOrder.LITTLE_ENDIAN).int
    fun scan(input:InputStream):List<MiniOpeningBatch.Hit>{
        val data=DataInputStream(input.buffered())
        var bytes=0
        var section=false
        var link=false
        var handle=-1
        var dlci=-1
        val out=mutableListOf<MiniOpeningBatch.Hit>()
        val frames=mutableListOf<String>()
        fun flush(){
            if(frames.isNotEmpty()){
                require(out.size<512)
                out.addAll(MiniOpeningBatch.scan(frames.joinToString("\n")))
                frames.clear()
            }
        }
        val header=ByteArray(8)
        while(true){
            val first=data.read()
            if(first<0)break
            header[0]=first.toByte()
            data.readFully(header,1,7)
            val size=header.int(4)
            require(size in 12..1048576 && size%4==0)
            bytes+=size
            require(bytes<=32*1024*1024)
            val block=ByteArray(size-8)
            data.readFully(block)
            require(block.int(block.size-4)==size)
            when(header.int(0)){
                0x0A0D0D0A->{require(!section && size>=28 && block.int(0)==0x1A2B3C4D);section=true}
                1->{require(section && !link && size>=20 && block.word(0)==201);link=true}
                6->{
                    require(link && size>=32 && block.int(0)==0)
                    val n=block.int(12)
                    require(n in 0..size-32 && block.int(16)==n)
                    if(n<5 || block.u(24)!=2)continue
                    val packet=block.copyOfRange(20,20+n)
                    if(n<19 || packet.word(7)!=n-9 || packet.word(9)!=n-13 ||
                        (packet.u(14) and 239)!=239 || packet.u(3)>1){flush();continue}
                    val h=packet.word(5) and 4095
                    val channel=packet.u(13) ushr 2
                    val short=(packet.u(15) and 1)==1
                    val length=(packet.u(15) ushr 1)+if(short)0 else packet.u(16)*128
                    val start=(if(short)16 else 17)+if(packet.u(14)==255)1 else 0
                    if(length !in 3..16384 || start+length+1!=n || packet[n-2].toInt()!=13 ||
                        packet[start].toInt()!=42){flush();continue}
                    val cmd=String(packet,start,length-1,Charsets.US_ASCII)
                    val tx=packet.u(3)==0
                    if(h!=handle || channel!=dlci)flush()
                    if(tx && (cmd.startsWith("*66") || cmd.startsWith("*64B_"))){
                        flush()
                        handle=h
                        dlci=channel
                        if(cmd.startsWith("*668_") || cmd.startsWith("*66A_") ||
                            cmd.startsWith("*64B_") || cmd=="*66F_80")frames.add(cmd)
                    }else if(frames.isNotEmpty()){
                        if(tx!=(frames.size%2==0) || frames.size>=8)flush()
                        else{
                            val closing=frames.last()=="*607"
                            frames.add(cmd)
                            if(closing)flush()
                        }
                    }
                }
                2,3->error("Unsupported packet block")
            }
        }
        require(link)
        flush()
        return out
    }
}
