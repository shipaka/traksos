package ru.traksos.minidiagnostic

/** Source-backed but not version-matched facts. They remain a separate index:
 * never upgrade to verified OEM dictionary rows or generic SAE/SPN labels. */
internal object MiniScaniaFieldCandidates {
    data class Row(val scope:String,val number:String,val meaning:String,val source:String,val sourceScope:String)
    private const val EMS5="https://truckmanualshub.com/scania-ems-fault-codes-5120-6149/"
    private const val EMS4="https://truckmanualshub.com/scania-ems-fault-codes-1316-4170/"
    private const val EMS8="https://procarmanuals.com/ems-scania-engine-control-unit-fault-codes-list-8192-11175/"
    private const val A="2110164 / 2110165 / 2110166 / 2110162 / 2110116"
    private const val B="2098547 / 2098546 / 2098545 / 2096902 / 2096901"
    private const val CD="2110163 / 2110160 / 9000000 / 2089202 / 2089201 / 2089200"
    private const val SDP1="https://www.scribd.com/document/393782867/Scania-Diag"
    private const val SDP2="https://ru.scribd.com/document/1044168939/XLER4X20005278378-2024-01-15-100151"
    private const val SDP3="https://es.scribd.com/document/505452526/weo385"
    private const val EBS="https://xn--80aeabmjl9bofjegk.xn--p1ai/oshibki-scania/scania-bms/"
    private const val EBSSCOPE="Справочная таблица Scania EBS5; номер и ПО данного блока не сопоставлены."
    private const val SDPSCOPE="Отчёт Scania SDP3 другого автомобиля; не подтверждает ПО данного ЭБУ."
    private const val ICLSCOPE="ICL2; номера в опубликованной таблице отличаются от данного блока."
    private const val COOSCOPE="COO7/8; номер и ПО данного блока не подтверждены."
    private fun ems(n:Int,m:String,u:String,s:String)=Row(MiniScaniaFaultReference.ems,n.toString(),m,u,"EMS; номера источника: "+s)
    private fun bms(n:Int,m:String,u:String,s:String=EBSSCOPE)=Row(MiniScaniaFaultReference.bms,n.toString(),m,u,s)
    private fun icl(n:Int,m:String,u:String)=Row(MiniScaniaFaultReference.icl,n.toString(),m,u,ICLSCOPE)
    private fun coo(n:Int,m:String,u:String,s:String=COOSCOPE)=Row(MiniScaniaFaultReference.coo,n.toString(),m,u,s)
    val entries=listOf(
        ems(5657,"Питание клеммы 30 исчезло прежде отключения клеммы 15.",EMS5,A),
        ems(5635,"Фактические обороты вентилятора отличаются от заданных.",EMS5,A+" / "+B+" / "+CD),
        ems(4106,"Нет CAN-данных датчика NOx; путь связи зависит от исполнения SCR.",EMS4,A+" / "+B),
        ems(4108,"Нарушена связь EMS с блоком SCR.",EMS4,A+" / "+B),
        ems(4114,"Система не набрала требуемое давление реагента за отведённое время.",EMS4,A),
        ems(4124,"Напряжение цепи питания дозатора реагента вне допустимого диапазона.",EMS4,A),
        ems(4144,"Сбой насосного модуля SCR: в одной версии неисправность или блокировка узла, в другой — недостаточная скорость насоса.",EMS4,A+" / "+B),
        ems(8263,"Обрыв или замыкание на массу цепи дозатора реагента.",EMS8,A+" / "+B),
        bms(21524,"Напряжение питания выключателя блокировки дифференциала выше допустимого.",SDP1,SDPSCOPE+" Стр. 3–4."),
        bms(31431,"Сигнал датчика износа колеса 3: чрезмерная разница износа на оси.",EBS+"1515-scania-bms-31431"),
        bms(31253,"Сигнал датчика износа колеса 3 ниже допустимого.",SDP2,SDPSCOPE+" Стр. 8–9."),
        bms(30919,"Датчик износа колеса 1: чрезмерная разница износа на оси.",SDP2,SDPSCOPE+" Стр. 8–9."),
        bms(30741,"Сигнал датчика износа колеса 1 ниже допустимого.",EBS+"1508-scania-bms-30741"),
        bms(14358,"Сигнал износа тормозных накладок указывает на предельный остаток; реальный износ необходимо проверить.",EBS+"1300-scania-bms-14358"),
        bms(31252,"Сигнал датчика износа колеса 3 выше допустимого.",EBS+"1513-scania-bms-31252"),
        bms(21525,"Напряжение питания выключателя блокировки дифференциала ниже допустимого.",EBS+"1339-scania-bms-21525"),
        bms(2790,"По красной CAN нет корректных данных от EMS.",SDP3,SDPSCOPE+" Стр. 10–11."),
        bms(3087,"Неисправность линии CAN-L прицепа.", "https://errordtc.com/en/scania/ebs/3087-can-trailer"),
        bms(3088,"Неисправность линии CAN-H прицепа.",EBS+"1209-scania-bms-3088"),
        bms(65513,"От координатора COO не получены корректные данные.",EBS+"2220-scania-bms-65513"),
        bms(2788,"Недействительные данные ELC на красной CAN.", "https://errordtc.com/en/scania/ebs/2788-the-red-can-bus"),
        icl(1794,"Низкое напряжение питания комбинации приборов.","https://acu.su/code/scania/49.html"),
        icl(4208,"Внутренняя неисправность динамика панели приборов.","https://acu.su/code/scania/49.html"),
        coo(689,"Сигнал датчика давления хладагента ниже допустимого.","https://acu.su/code/scania/42.html"),
        coo(65424,"Вторичное сообщение BMS: получены недостоверные данные о скорости колеса.","https://acu.su/code/scania/42.html"),
        coo(801,"Для МКПП с соответствующим ПО: сигнал задней передачи присутствует при незадействованной задней передаче.","https://www.scribd.com/document/1068541732/TID-0002473-01","Scania Ti16-14 05 08, 2014, стр.2; COO7 с обновлённым ПО и МКПП, P/G/R 10.2009–02.2012; исполнение и ПО уточнить.")
    )
    private val byKey=entries.associateBy{it.scope to it.number}
    init { require(entries.size==26 && byKey.size==entries.size) }
    fun find(scope:String?,number:String):Row?=byKey[scope to number]
}
