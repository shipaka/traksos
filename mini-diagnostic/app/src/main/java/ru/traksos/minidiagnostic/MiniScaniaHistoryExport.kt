package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.OutputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction

/** Derived shareable file. It is not the raw journal or an ECU identity export.
 * No names, timestamps, UUIDs, aliases, raw bytes or untrusted free text. */
internal object MiniScaniaHistoryExport {
    private const val HEADER="session,address,code,read_status,reference_status,activity,reference_text\n"
    private const val MAX_OUTPUT=8*1024*1024
    private fun quote(value:String)="\""+value.replace("\"","\"\"").replace("\r"," ").replace("\n"," | ")+"\""
    private fun line(vararg values:String)=values.joinToString(","){quote(it)}+"\n"
    private fun fileText(file:File):String {
        val out=ByteArrayOutputStream()
        file.inputStream().use{stream->
            val buf=ByteArray(8192)
            while(true){
                val n=stream.read(buf)
                if(n<0)break
                check(n>0 && out.size()+n<=AutocomLocalJournal.MAX_BYTES)
                out.write(buf,0,n)
            }
        }
        return Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(out.toByteArray())).toString()
    }
    internal fun render(session:Int,log:String):Sequence<String> = sequence {
        require(session>0)
        val a=MiniFamilyHistory.scania(log) ?: return@sequence
        if(a.blocks.isEmpty())yield(line(session.toString(),"","","SESSION_UNREAD","","UNKNOWN","No confirmed block records."))
        for(row in a.blocks){
            val address=row.id.removePrefix("S6_")
            if(!ScaniaS6.acceptsAddress(address))continue
            val reference=a.reference(row)
            if(row.codes.isEmpty()){
                val status=when{
                    a.clean && row.complete && row.responded -> "EMPTY_LIST_CONFIRMED"
                    a.safeScope && row.complete && row.responded && a.terminal in setOf("FAILED","CANCELLED") -> "CLOSED_EMPTY_BLOCK_PARTIAL_SESSION"
                    row.readNote==CdpReadObservation.NO_DATA.label -> "NO_ECU_DATA"
                    !a.safeScope -> "PARTIAL"
                    else -> "LIST_UNREAD"
                }
                val note=if(status=="CLOSED_EMPTY_BLOCK_PARTIAL_SESSION")
                    "Observed empty list for this closed block only; overall scan incomplete." else ""
                yield(line(session.toString(),address,"",status,"","UNKNOWN",note))
            }
            for(raw in row.codes){
                val number=Regex("Код ([0-9]{1,5})").matchEntire(raw.substringBefore('\n'))?.groupValues?.get(1)
                    ?: continue
                val shown=miniOemCodeDisplay(raw,reference)
                // Never serialize the raw HEX record or identity payload.
                val description=shown.lines().drop(1).filterNot{it.startsWith("Запись HEX ")}
                val kind=when {
                    MiniScaniaFaultReference.ambiguous(reference,raw)->"AMBIGUOUS"
                    description.firstOrNull()?.startsWith("Вторичный справочник для номера ЭБУ")==true->"PART_MATCHED_SECONDARY"
                    description.firstOrNull()?.startsWith("Справочно: версия ЭБУ не подтверждена")==true->"VERSION_UNCONFIRMED"
                    else->"UNRESOLVED"
                }
                val status=if(a.clean && row.complete)"COMPLETE_LIST" else if(a.safeScope && row.complete)"CLOSED_BLOCK_PARTIAL_SESSION" else "PARTIAL"
                yield(line(session.toString(),address,number,status,kind,"UNKNOWN",description.joinToString(" | ")))
            }
        }
    }
    fun write(output:OutputStream,files:List<File>){
        output.write(HEADER.toByteArray(Charsets.UTF_8))
        var bytes=HEADER.length
        var limited=false
        loop@ for((index,file) in files.withIndex()){
            val log=runCatching{fileText(file)}.getOrNull()
            val rows=if(log==null)listOf(line((index+1).toString(),"","","FILE_UNREADABLE","","UNKNOWN",""))
                else runCatching{render(index+1,log).toList()}.getOrElse{
                    listOf(line((index+1).toString(),"","","FILE_UNREADABLE","","UNKNOWN",""))
                }
            for(row in rows){
                val value=row.toByteArray(Charsets.UTF_8)
                if(bytes+value.size>MAX_OUTPUT-128){limited=true;break@loop}
                output.write(value);bytes+=value.size
            }
        }
        if(limited)output.write(line("","","","LIMIT_REACHED","","","Derived export is incomplete; original journal is unchanged.").toByteArray(Charsets.UTF_8))
    }
}
