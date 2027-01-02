package ru.traksos.minidiagnostic

import java.io.IOException
import java.util.Collections
import java.util.Locale

/** The eight TGX-labelled K3 entries and eight individually matched equipment
 * variants in MiniProfileData. F0 requests follow the MiniFamilyRoutes importer.
 * The wiring manuals establish equipment and lines, not a recorded CDP+ session. */
internal enum class MiniManKwp(val address:String,label:String,explicitLength:Boolean=false){
    EDC7("10","Двигатель EDC7, 6 цилиндров"),
    FFR("20","FFR Step 11",true),
    ZBR2("21","ZBR2"),
    ECAS2("38","Пневмоподвеска ECAS2 WABCO через шлюз KWP-on-CAN"),
    BHTC("98","Климат BHTC",true),
    D5W("9A","Отопитель D5W SC"),
    AIRTRONIC("9C","Отопитель Airtronic D2/D4"),
    TRW("A8","Дверь TRW"),
    // MAN T58, 1st ed., pp. 47–49, TGS/TGX system structure of K-lines.
    // X200 pin 3, 16202 via X2544. A144, A312, A626 and A384 respectively.
    // https://www.scribd.com/document/930443308/MAN-Electrical-System-Electronically-Controlled-Rear-Axle-Steering-RAS-EC1
    INTARDER("2D","Intarder"),
    KSM("D0","Модуль надстройки KSM"),
    HYDRODRIVE("1B","Гидропривод передней оси HydroDrive",true),
    RAS("31","Подруливание задней оси RASEC (RAS-EC1)",true),
    // MAN TI 251200bpl, pp. 1, 10–12. TGX D20/D26 with PriTarder A144 and X2544.
    // https://www.scribd.com/document/932952165/251200pl-Pri-Tarder
    PRITARDER("2C","Pritarder · D20/D26",true),
    // MAN T18 6th ed., pp. 31–35. D2868 Euro 5 has ISO K-line on both C32
    // connectors B. The catalogue address alone does not establish master/slave.
    // https://pdfcoffee.com/man-t18-edc7-comon-rail-81992986842-eng-pdf-pdf-free.html
    EDC7_V8("14","Двигатель EDC7 C32 V35 V8 · D2868 Евро-5"),
    // MAN EBS 5: DIAGNOSIS (gateway A403) and "Address: 2a" in the SPN list.
    // https://pdfcoffee.com/ebs5-man-pdf-free.html
    // SIM 2 exact opening has a single byte 2A. The raw lookup key "2AA"
    // remains conflicting. Never shorten a key or copy SIM 1's 0B CAN address.
    EBS5("2A","Тормоза EBS 5 через шлюз A403"),
    // ZBR2, 81.99198-0787, "SPN list ... (OBDU)", address fb, M/10 on 16202.
    // https://www.scribd.com/document/825394266/81991980787-326-1-ZBR2-ENG
    // https://www.jaltest.com/en/coverage/29464/1/3/694/truck/man/tgx/
    OBDU("FB","ZBR2 · бортовая диагностика OBDU");

    val title=label+" · "+address
    val id get()="MAN_K3_"+address
    private val open=if(explicitLength)"*64B_03_80_${address}_F0_01_3E" else "*64B_03_81_${address}_F0_3E"
    private val identify=if(explicitLength)"*608_80_${address}_F0_02_1A_80" else "*608_82_${address}_F0_1A_80"
    private val read=if(explicitLength)"*608_80_${address}_F0_04_18_02_FF_FF" else "*608_84_${address}_F0_18_02_FF_FF"
    private val close=if(explicitLength)"*607_80_${address}_F0_01_82" else "*607_81_${address}_F0_82"
    val commands:List<String> = Collections.unmodifiableList(listOf(open,identify,"*203",read,close,"*203"))

    fun run(ask:(String,Long)->String,event:(String)->Unit):MiniBenchResult {
        var identified=false
        var records:List<String>?=null
        fun send(cmd:String):String {
            if(Thread.currentThread().isInterrupted)throw InterruptedException()
            val reply=ask(cmd,if(cmd==open)10000L else 5000L)
            if(!reply.startsWith('*') || reply.length>4096 || reply.any{it !in ' '..'~'})throw IOException()
            return reply
        }
        fun finish(note:String,complete:Boolean=false,refused:Boolean=false,lost:Boolean=false):MiniBenchResult {
            val codes=records.orEmpty()
            val row=MiniScanBlock(id,title,codes,complete,refused=refused,responded=identified,
                readNote=if(complete)null else note,origins=codes.mapIndexed{i,code->
                    MiniFaultOrigin(id,i,code,"MAN TGX · пробное чтение KWP","K3 · ЭБУ $address · тестер F0",null)
                })
            val message=buildList {
                add(title+" · команды рассчитаны по каталогу и формату импорта. Записи сеанса с машиной пока нет.")
                add(note)
                addAll(codes)
            }.joinToString("\n")
            return MiniBenchResult(if(complete)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED,
                message,transportIssue=lost,addressedCleanRefusal=refused,blocks=listOf(row))
        }
        fun idle()=KnorrRead.idle{send(it)}
        try {
            if(CdpPreparation.run({send(it)},ScaniaS6.AdapterIdentity())!="READY")
                return finish("Адаптер не готов к чтению.")
            event(id+"_CALCULATED_OPEN")
            when(val reply=send(open)){
                "*2" -> event(id+"_OPEN_ACCEPTED")
                "*Wrong target","*No respons" -> {
                    if(!idle() || !idle())return finish("После отказа канал не подтвердил готовность.",lost=true)
                    event(id+"_REFUSAL_IDLE")
                    return finish(if(reply=="*Wrong target")"Адаптер отклонил адрес блока." else "Блок не ответил при открытии.",
                        refused=true)
                }
                else -> return finish("Открытие не подтверждено. Опрос остановлен.",lost=true)
            }
            val identity=send(identify)
            if(identity=="*127 26 120")return finish("Блок ещё готовит ответ на идентификацию.",lost=true)
            val bytes=canonical(identity,"*90 128 ")
            identified=bytes!=null && bytes.any{it.toInt() !in setOf(0,-1,32)}
            if(identified){
                event(id+"_ID_RECEIVED")
                if(!active.matches(send("*203")))return finish("Активный канал не подтверждён.",lost=true)
                event(id+"_LIST_REQUEST")
                val raw=send(read)
                if(raw=="*127 24 120")return finish("Блок ещё готовит ответ на запрос ошибок.",lost=true)
                records=decode(raw)
            }
            if(send(close)!="*1" || !idle())return finish("Завершение обмена не подтверждено. Результат неполный.",lost=true)
            event(id+"_CLOSE_OK")
            if(!identified)return finish("Идентификация не подтверждена. Список ошибок не запрашивался.")
            val codes=records ?: return finish("Список ошибок не получен или ответ не распознан.")
            return finish(if(codes.isEmpty())"Блок вернул пустой список." else "Получено записей · "+codes.size,complete=true)
        }catch(e:Exception){
            if(e is InterruptedException)Thread.currentThread().interrupt()
            return finish("Обмен прерван. Результат неполный.",lost=true)
        }
    }

    private companion object {
        val active=Regex("[*]1 [0-9]{4}")
        val leadingZero=Regex(" 0[0-9]")
        fun canonical(raw:String,prefix:String)=if(leadingZero.containsMatchIn(raw))null else ScaniaS6.payload(raw,prefix)
        fun decode(raw:String):List<String>? {
            val bytes=canonical(raw,"*88 ") ?: return null
            val count=bytes[0].toInt() and 255
            if(bytes.size!=1+3*count)return null
            return List(count){i->
                val offset=1+i*3
                "Код %02X%02X · статус %02X".format(Locale.ROOT,bytes[offset],bytes[offset+1],bytes[offset+2])
            }
        }
    }
}
