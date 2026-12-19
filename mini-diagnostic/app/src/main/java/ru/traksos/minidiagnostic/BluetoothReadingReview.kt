package ru.traksos.minidiagnostic

internal object BluetoothReadingReview {
    private val signals=MiniJ1939Parameters.signals.associateBy{it.spn}
    private val names by lazy { TruckSystem.values().flatMap{MiniParameterCatalog.graphs(it)}.flatMap{it.channels}.associateBy{it.id} }
    private val status=mapOf("INVALID" to "Неверный формат","NO_DATA" to "Нет данных",
        "ADAPTER_ERROR" to "Отказ адаптера","NO_DM1_MATCH" to "Источник не совпал с DM1",
        "NOT_OBSERVED" to "Ответ не записан","SKIPPED_LIMIT" to "Достигнут лимит журнала")
    private fun fromHex(raw:String):String? {
        if(raw.length !in 2..287)return null
        return raw.split(" ").map { if(it.length!=2)return null else (it.toIntOrNull(16)?:return null).toChar() }.joinToString("")
    }
    fun rows(log:String):List<String>{
        val out=mutableListOf<String>()
        val mp=log.lineSequence().firstOrNull()?.endsWith(" MODE=mp3snapshot")==true
        var block:Mp3Snapshot?=null
        var tx=""
        var rx=""
        var sent=false
        var end="Окончание сеанса не записано"
        var last=""
        for(line in log.lineSequence()){
            val v=line.split(" ",limit=3)
            if(v.size!=3)continue
            val data=v[2]
            when(v[1]){
                "END"-> end=when(data.substringBefore(' ')){
                    "SPP_CONNECTED"->"Сеанс завершён"
                    "CANCELLED"->"Сеанс отменён"
                    else->"Сеанс не завершён успешно"
                }
                "TX_ATTEMPT"->{
                    tx=fromHex(data)?.removeSuffix("\r").orEmpty()
                    sent=false
                    rx=""
                    last=when{
                        tx.startsWith("*608V00_")->"Запрос PGN "+tx.removePrefix("*608V00_").replace("_","")
                        tx.contains("_22_1D_")->"Группа 1D"+tx.substringAfter("_22_1D_").take(2)
                        tx.contains("_21_03")->"Идентификация 2103"
                        else->last
                    }
                }
                "RX"->if(mp && sent && tx.isNotEmpty()){
                    val part=fromHex(data)
                    if(part==null || rx.length+part.length>96){tx="";continue}
                    rx+=part
                    if(rx.endsWith("\r")){
                        val result=mpRow(block,tx,rx)
                        if(result!=null)out.add(result)
                        tx=""
                    }
                }
                "EVENT"->when{
                    data=="TX_OK"->sent=true
                    data.startsWith("MP3_SNAPSHOT_")->block=Mp3Snapshot.values().find{it.name==data.removePrefix("MP3_SNAPSHOT_")}
                    data.startsWith("J1939_ROUTE_")->out.add("Маршрут "+data.removePrefix("J1939_ROUTE_"))
                    data.startsWith("J1939_SNAPSHOT_V1 ")->{
                        val row=data.substringAfter(' ')
                        if(row.startsWith("EXTRA ")){out.add(row.drop(6));continue}
                        val fields=row.split(' ').associate{it.substringBefore('=') to it.substringAfter('=')}
                        val state=fields["STATUS"]
                        if(row.startsWith("SERIES_END")){out.add("Серия · "+state+" · получено "+fields["COUNT"]);continue}
                        val head=listOfNotNull(fields["ROUTE"],fields["SAMPLE"]?.let{"Замер $it"},fields["REQUESTED_PGN"]?.let{"PGN $it"},
                            fields["SA"]?.toIntOrNull()?.let{"SA "+it.toString(16).uppercase().padStart(2,'0')}).joinToString(" · ")
                        if(state=="CANDIDATE"){
                            val values=fields.mapNotNull{(key,value)->
                                if(!key.startsWith("SPN"))return@mapNotNull null
                                val spn=key.drop(3).toIntOrNull()?:return@mapNotNull null
                                val name=if(spn==4154) "Добавка к моменту" else signals[spn]?.let{names[it.channel]?.title}?:"Показание"
                                val number=value.substringBefore('[')
                                val unit=value.substringAfter('[',"").substringBefore(']').replace('_',' ')
                                "SPN $spn · $name · "+if(number=="NA")"недоступно" else "$number $unit"
                            }
                            out.add((listOf(head)+values).joinToString("\n"))
                        }else if(state=="DATA"){
                            val missing=fields["EMPTY_SEGMENTS"]?.toIntOrNull()?:0
                            if(missing>0)out.add("$head · пустых ответов $missing")
                        }else out.add(head+" · "+(status[state]?:state.orEmpty()))
                    }
                }
            }
        }
        if(out.isEmpty())out.add("Нет расшифрованных параметров в журнале")
        val prefix=if(mp)"MP3 · "+(block?.label?:"блок неизвестен") else "J1939"
        return listOf(prefix+"\n"+end+if(last.isEmpty())"" else "\nПоследняя попытка · $last")+out
    }
    private fun mpRow(m:Mp3Snapshot?,tx:String,rx:String):String?{
        if(tx=="*203"){
            val supply=AutocomMetadata.parse(MetadataField.SUPPLY,rx) as? MetadataValue.Voltage ?:return null
            return "Питание CDP+ · "+java.lang.String.format(java.util.Locale.ROOT,"%.2f",supply.centivolts/100.0)+" В"
        }
        if(m==null || !tx.startsWith("*608_") || !tx.contains("_"+m.addr+"_F2_"))return null
        val group=m.groups.firstOrNull{tx.contains("_22_1D_0"+it)}?:return null
        val key=m.name+" "+m.addr+" · 1D0"+group
        val a=rx.removeSuffix("\r").removePrefix("*").split(" ").mapNotNull{it.toIntOrNull()}
        if(!rx.matches(Regex("""\*[0-9]{1,3}( [0-9]{1,3}){6}\r""")) || a.take(3)!=listOf(98,29,group) || a.any{it !in 0..255})return "$key · ответ не распознан"
        val hex=a.drop(3).joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
        return "$key · $hex\n"+BrandParameterCalc.decode(key,hex)
    }
}
