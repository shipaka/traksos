package ru.traksos.minidiagnostic

/** The FAW source explicitly distinguishes CAN1 ISO 15765-4 from CAN2 J1939.
 * Addressing: CA6SM4 manual V2.0 §§ 6.8 and 7.4.1, pp. 97–98.
 * https://www.scribd.com/document/801488640/
 * ISO 27145-6:2023 table 4: functional F810, accept only value 01.
 * Service 19 42: https://www.btv.fr/wp-content/uploads/2024/09/CDC-6C-Lecteur-OBD20231219.pdf#page=15
 * ISO-TP headers from the catalogue are trial adapter templates. Neither an
 * engine name nor a confirmed CAN ID is evidence of WWH-OBD support.
 */
internal object MiniChinaCan {
    const val discover="*668_1_500_18DB33F1_18DAF100_000_0_22_F8_10#"
    const val read="*668_1_500_18DA00F1_18DAF100_000_0_19_42_33_08_1E#"
    val commands=listOf(discover,"*607","*203",read,"*607","*203")

    // CN109905488A, p. 14, table 6. D1 only. Do not move the 1/9 D2 rows,
    // reverse EMS/DCU directions, or assume every vehicle has the Y26B wiring.
    // https://patentimages.storage.googleapis.com/15/57/c0/558bcf6bf8d4f2/CN109905488A.pdf#page=14
    private val basic=listOf(MiniUdsTarget("25","Шлюз GW","FA"),MiniUdsTarget("F4","Телематика T-BOX","FA"))
    private const val d1="Только диагностическая линия D1 на 6/14, 500 кбит/с. Сверьте схему комплектации и кабель. Линия D2 на 1/9 исключена."
    val groups by lazy { listOf(
        MiniUdsGroup("FAW_CA6SM4","FAW · J7 / J6V / JH6 LNG · CA6SM4",
            "Только CA6SM4 с WWH-OBD, CAN1 на 6/14, 500 кбит/с. Проверьте схему двигателя и прямой кабель. "+
            "Для JH6 проверьте исполнение Econtrols. Исключены дизель, Weichai, CAN2 и J1939.",
            listOf(MiniUdsTarget("00","Двигатель · подтверждённые ошибки выбросов","F1",wwh=true))),
        MiniUdsGroup("YUEJIN_D1","Yuejin · D20 China VI · D1",d1,basic),
        MiniUdsGroup("YUEJIN_Y26B","Yuejin · D20 China VI · D1 с Y26B",
            d1+" Только исполнение Y26B с BCM на D1.",basic+MiniUdsTarget("21","Кузовная электроника BCM","FA"))
    ) }

    private fun hex(n:Int)=n.toString(16).uppercase().padStart(2,'0')
    private val decimal=Regex("0|[1-9][0-9]{0,2}")
    private val idle=Regex("[*]0 [1-9][0-9]{3}")
    private fun codes(raw:String):List<String>? {
        if(!raw.startsWith("*89 66 51 ") || raw.length>16384)return null
        val bytes=raw.drop(1).split(' ').map{word->
            if(!decimal.matches(word) || word.toInt()>255)return null
            word.toInt().toByte()
        }.toByteArray()
        val t=WwhTruckReport.decode(bytes) ?: return null
        if(t.group!=0x33 || (t.statusMask and 8)==0 || (t.severityMask and 0x1E)==0)return null
        return t.entries.map{e->
            val d=e.dtc
            if(d.number==0 || d.number==0xFFFFFF || d.effectiveStatus!=d.statusByte ||
                (d.statusByte and 8)==0 || (e.severity and t.severityMask)!=e.severity ||
                (e.severity and 0x1E)==0)return null
            "DTC "+d.code+" · статус "+hex(d.statusByte)+" · класс "+hex(e.severity)
        }
    }

    /** CDP filters a single receiver during the functional query. The table is
     * read on a fresh physical channel, never addressed to all responders. */
    fun run(step:MiniDriverStep.Uds,ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult {
        require(step.groupKey=="FAW_CA6SM4" && step.target==groups.first().targets.single())
        var confirmed=false
        var records:List<String>?=null
        fun send(cmd:String):String {
            if(Thread.currentThread().isInterrupted)throw InterruptedException()
            return ask(cmd,if(cmd.startsWith("*668"))12000L else 3500L).also{raw->
                check(raw.length in 2..16384 && raw.first()=='*' && raw.all{it in ' '..'~'})
                check(raw!="*127 34 120" && raw!="*127 25 120")
            }
        }
        fun close(){check(send("*607")=="*1" && idle.matches(send("*203")))}
        fun result(note:String,lost:Boolean=false):MiniBenchResult {
            val done=confirmed && records!=null && !lost
            val channel="18DA00F1 → 18DAF100 · 500 кбит/с"
            val codes=records.orEmpty()
            val row=MiniScanBlock(step.id,step.title,codes,done,responded=confirmed,
                readNote=if(done)null else note,ecuIdentity=if(confirmed)"WWH-OBD · F810 01" else null,
                origins=codes.mapIndexed{i,v->MiniFaultOrigin(step.id,i,v,"WWH-OBD · 19 42 33 08 1E",channel,null)})
            return MiniBenchResult(if(done)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
                (listOf(step.title,channel,note)+codes).joinToString("\n"),transportIssue=lost,blocks=listOf(row))
        }
        return try {
            check(send("*20A")=="*CDP+" && send("*201") in setOf("*3200","*3201") && idle.matches(send("*203")))
            event(step.id+"_F810")
            confirmed=send(discover)=="*98 248 16 1"
            close()
            if(!confirmed)return result("WWH-OBD двигателя не подтверждён. Ошибки не запрашивались.")
            event(step.id+"_EMISSIONS")
            records=codes(send(read))
            close()
            result(records?.let{"Подтверждённых ошибок выбросов · "+it.size}
                ?: "Ответ 59 42 33 не получен или не соответствует запросу.")
        }catch(e:Exception){
            if(e is InterruptedException)Thread.currentThread().interrupt()
            result("Обмен прерван или закрытие канала не подтверждено.",true)
        }
    }
}
