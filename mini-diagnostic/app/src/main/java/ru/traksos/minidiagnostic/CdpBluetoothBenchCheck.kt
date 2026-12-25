package ru.traksos.minidiagnostic

/** Exact observations from the 25.12.2026 isolated 24 V bench. The PC
 * capture clock says 21.12; its menu labels are operator context, not ECU IDs.
 * No routes are registered with vehicle readers and no arbitrary TX is accepted. */
internal enum class CdpBtBenchProfile(
    val title:String,val detail:String,val make:String?,val models:Set<String>,val year:Int?,
    internal val opening:String,internal val waitMs:Long,internal val next:String?=null,
    internal val closing:String="*607",val usbReadEvidence:Boolean=false
){
    TEBS_E_FRONT("WABCO TEBS E · ISO 7638","125 кбит/с; поле 0B/000; *256, затем ожидание 606T без RX. USB: только ответ адаптера, не список DTC.",null,emptySet(),null,TrailerIso7638.F1,5000,"*606T"),
    TEBS_FRONT("WABCO TEBS · ISO 7638","125 кбит/с; поле 050 отличается; *256, затем ожидание без RX.",null,emptySet(),null,"*66B_1_125_18CEC8F1_18CEF1C8_050_0B_18CEC8F1_0B_01_3E_FF_FF_FF_FF_FF_100#",5000,"*606T"),
    WKS2_FRONT("WABCO WKS2 · ISO 7638","125 кбит/с; поле 0A; *256, затем ожидание без RX; отдельное закрытие 607_01_20.",null,emptySet(),null,"*66B_1_125_18CEC8F1_18CEF1C8_000_0A_18CEC8F1_0A_01_3E_FF_FF_FF_FF_FF_100#",5000,"*606T","*607_01_20"),
    TEBS_E_SIDE("WABCO TEBS E · боковой","250 кбит/с; другой адрес. Только настройка/закрытие; последующие операции оригинала не воспроизводятся.",null,emptySet(),null,"*66B_1_250_18CE0BF1_18CEF10B_000_0B_18CE0BF1_0B_01_3E_FF_FF_FF_FF_FF_0H10L08#",5000),
    TEBS_SIDE("WABCO TEBS · боковой","Семейство 61D; точный отказ *No respons примерно через 18 с. Распиновка не установлена.",null,emptySet(),null,"*61D_0A_80_0B_FF_01_3E",23000),
    WKS_SIDE("WABCO WKS · боковой","Семейство 660; отказ 5 baud примерно через 14 с. Повтор на границе WKS/WKS2 не устанавливает модель.",null,emptySet(),null,"*660_A8_8A_1E",19000),
    WABCO_SUSPENSION("WABCO · подвеска","Иная команда 660; отказ 5 baud. Не подменять профиль WKS.",null,emptySet(),null,"*660_9B_92_1E",19000),
    ISUZU_F_ENGINE("Isuzu F 2016 · 4HK1","667 · 500 кбит/с; ответ *255, не список ошибок.","Isuzu",setOf("F series"),2016,"*667_0_500_24A_54A_64A_24A_01_3E_00_00_00_00_00_00_400_3E#",5000),
    ISUZU_F_ABS("Isuzu F 2016 · ABS ESC","Семейство 619 отдельно от двигателя; *No respons примерно через 18 с.","Isuzu",setOf("F series"),2016,"*619_07_80_28_F1_01_3E",23000),
    ISUZU_N_ENGINE("Isuzu N 2011 · 4HK1TS","667 · 500 кбит/с; другая пара адресов, *255.","Isuzu",setOf("N series"),2011,"*667_0_500_7E0_5E8_7E8_7E0_01_3E_00_00_00_00_00_00_400_20#",5000),
    SCANIA_G_ENGINE("Scania G 2013 · EMS DC13/DC9","66A · 250 кбит/с; адрес 00. Старый USB: идентификация и DTC; новый Bluetooth без ЭБУ: *255.","Scania",setOf("G","G Series"),2013,"*66A_1_250_18DA00FA_18DAFA00_000_0",5000,"*608_1A_80",usbReadEvidence=true),
    SCANIA_G_REAR("Scania G 2013 · задняя подвеска","66A · 250 кбит/с; адрес 2F. Старый USB: идентификация и пустой список; новый Bluetooth: F187 без данных.","Scania",setOf("G","G Series"),2013,"*66A_1_250_18DA2FFA_18DAFA2F_000_0",5000,"*608_22_F1_87",usbReadEvidence=true),
    SCANIA_G_COORDINATOR("Scania G 2013 · координатор","66A · 250 кбит/с; адрес 27. Старый USB: идентификация и DTC; новый Bluetooth: *255.","Scania",setOf("G","G Series"),2013,"*66A_1_250_18DA27FA_18DAFA27_000_0",5000,"*608_1A_80",usbReadEvidence=true),
    SCANIA_S_ENGINE_18("Scania S 2018 · EMS DC16 / 18DA","66A · 500 кбит/с; 18DA, иной заголовок; отсутствие идентификации в USB и Bluetooth.","Scania",setOf("S"),2018,"*66A_1_500_18DA00FA_18DAFA00_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400",5000,"*608_1A_80"),
    SCANIA_S_ENGINE_1C("Scania S 2018 · EMS DC16 / 1CDA","66A · 500 кбит/с; 1CDA; не переносить DTC от G.","Scania",setOf("S"),2018,"*66A_1_500_1CDA00FA_1CDAFA00_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400",5000,"*608_1A_80"),
    SCANIA_S_COORDINATOR("Scania S 2018 · координатор","66A · 500 кбит/с; адрес 27, 1CDA; *256 и *255, не DTC.","Scania",setOf("S"),2018,"*66A_1_500_1CDA27FA_1CDAFA27_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400",5000,"*608_1A_80"),
    VOLVO_FH4_ENGINE("Volvo FH4 2019 · D16K/D13K","668 · 500 кбит/с; одинаковая команда двух меню двигателя, *255.","Volvo",setOf("FH","FH4","FH (4 поколение)"),2019,"*668_1_500_18DA10F2_18DAF210_000_18DA10F2_02_3E_00_00_00_00_00_00_050_22_F1_91#",5000),
    VOLVO_FH4_EBS("Volvo FH4 2019 · EBS","668 · 500 кбит/с; иная пара адресов, *255.","Volvo",setOf("FH","FH4","FH (4 поколение)"),2019,"*668_1_500_18DA28F2_18DAF228_000_18DA28F2_02_3E_00_00_00_00_00_00_050_22_F1_91#",5000),
    VOLVO_FM12_ENGINE("Volvo FM12 2003 · дизель","66F / J1708; *Wrong cable!; кабель и чтение не установлены.","Volvo",setOf("FM12"),2003,"*66F_80",5000);

    companion object {
        fun forTruck(make:String,model:String,year:Int)=entries.filter{it.make==make && model in it.models && it.year==year}
        val trailers get()=entries.filter{it.make==null}
        const val sourceNote="Стенд 25.12.2026: CDP+ FW3201, 24 В, без ЭБУ. Часы ПК в файле — 21.12.2026. 36 Bluetooth-сеансов; 574 TX / 570 RX; 15 из 36 команд совпали с четырьмя USB-записями. Метки меню не идентификация блоков."
        const val genericNote="Generic OBD: 4 попытки (*650 → *1; выбор *652_9_8 или *652 → *1). Название протокола и DM1/DM2 не получены. Это не разрешение определять J1939 или переключать неизвестные контакты."
    }
}

internal enum class CdpReadObservation(val label:String){
    NO_DATA("Адаптер вернул *255: данных ЭБУ нет, не ноль ошибок"),
    NO_RESPONSE("Адаптер сообщил *No respons: ответа блока нет"),
    NO_5BAUD("Адаптер сообщил об отсутствии ответа на 5 baud"),
    NO_INIT("Адаптер сообщил об отсутствии ответа инициализации"),
    CABLE_REJECTED("Адаптер отклонил кабель; сверить документацию"),
    REFUSED("Адаптер отклонил запрос; состояние ЭБУ неизвестно"),
    SETUP_ACK("Настройка принята адаптером; ответ ЭБУ не доказан"),
    TRANSPORT_ACK("Ответ адаптера; идентификация ЭБУ не подтверждена"),
    NO_FRAME("За 35 секунд ответ не записан; это не ноль ошибок"),
    UNKNOWN("Ответ не распознан; данные ЭБУ не подтверждены");
    val explicitNoData get()=this in setOf(NO_DATA,NO_RESPONSE,NO_5BAUD,NO_INIT,CABLE_REJECTED,REFUSED,NO_FRAME)
    companion object {
        fun exact(reply:String)=when(reply){
            "*255" -> NO_DATA
            "*No respons" -> NO_RESPONSE
            "*No answer to 5baud init!","*No respons to 5baud!" -> NO_5BAUD
            "*No answer to init!","*No response to ECU init" -> NO_INIT
            "*Wrong cable!" -> CABLE_REJECTED
            "*!","*! 0x02" -> REFUSED
            "*256" -> SETUP_ACK
            "*1","*2" -> TRANSPORT_ACK
            else -> UNKNOWN
        }
    }
}

/** A separate bounded sequence, never called from a vehicle reader. Empty
 * reply is only allowed by the transport for a full 35 s 606T wait. */
internal object CdpBluetoothBenchCheck {
    enum class Stage { PREPARATION_FAILED, OPEN_UNRECOGNIZED, CLOSE_UNCONFIRMED, COMPLETE, INTERRUPTED }
    data class Result(val stage:Stage,val observation:CdpReadObservation?=null,val setup:Boolean=false,val close:Boolean=false){
        val outcome get()=if(stage==Stage.COMPLETE && close && observation?.explicitNoData==true)MiniBenchOutcome.SPP_NO_ECU_DATA
            else if(stage==Stage.COMPLETE && close)MiniBenchOutcome.SPP_CONNECTED else MiniBenchOutcome.FAILED
        fun lines(profile:CdpBtBenchProfile):List<String> = listOf(profile.title,"Изолированная проверка адаптера, не диагностика машины.",
            if(setup)"Настройка принята адаптером." else "Настройка не подтверждена отдельно.",
            observation?.label ?: "Ответ не подтверждён.",
            if(close)"Закрытие канала и готовность адаптера подтверждены." else "Закрытие/готовность не подтверждены.",
            "Ошибки не запрашивались. Физическая совместимость не подтверждена.")
    }
    fun run(profile:CdpBtBenchProfile,isolatedConfirmed:Boolean,ask:(String,Long)->String,event:(String)->Unit={}):Result {
        require(isolatedConfirmed){"ISOLATED_BENCH_REQUIRED"}
        var setup=false
        var obs:CdpReadObservation?=null
        fun send(cmd:String,ms:Long=5000L)=ask(cmd,ms)
        return try{
            event("BT_BENCH_PREP")
            if(CdpPreparation.run({cmd->send(cmd)},ScaniaS6.AdapterIdentity())!="READY")return Result(Stage.PREPARATION_FAILED)
            obs=CdpReadObservation.exact(send(profile.opening,profile.waitMs))
            setup=obs==CdpReadObservation.SETUP_ACK
            event("BT_BENCH_OPEN_"+obs.name)
            if(obs==CdpReadObservation.UNKNOWN)return Result(Stage.OPEN_UNRECOGNIZED,obs)
            if(setup && profile.next!=null){
                val next=profile.next
                val rx=send(next,if(next=="*606T")35000L else 5000L)
                obs=if(next=="*606T" && rx.isEmpty())CdpReadObservation.NO_FRAME else CdpReadObservation.exact(rx)
                event("BT_BENCH_REPLY_"+obs.name)
            }
            // Never assume a variant close is interchangeable. On a completed
            // exact observed refusal the old application performed this close.
            if(send(profile.closing)!="*1" || !KnorrRead.idle { cmd->send(cmd) })return Result(Stage.CLOSE_UNCONFIRMED,obs,setup)
            event("BT_BENCH_CLOSE_OK")
            Result(Stage.COMPLETE,obs,setup,true)
        }catch(e:Exception){if(e is InterruptedException)Thread.currentThread().interrupt();Result(Stage.INTERRUPTED,obs,setup)}
    }
}
