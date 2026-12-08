package ru.traksos.minidiagnostic

// Existing display-code repair guidance, not an active test or a universal fitment table.
internal object MercedesCoolantReference {
    private const val BASE="https://emdi.app/en-us/documents/"
    private val inlet=MiniRepairMaterial("GF20.00-W-4110H · B607",BASE+"gf2000w4110h")
    private val outlet=MiniRepairMaterial("GF20.00-W-4100H · B606",BASE+"gf2000w4100h")
    private val logic=MiniRepairMaterial("GF07.16-W-4012H · измерение температуры ОЖ",BASE+"gf0716w4012h")
    private val leak=MiniRepairMaterial("AR20.00-W-1010H / BE20.30-N-1001-01H · герметичность",BASE+"ar2000w1010h")
    private val mdOutlet=MiniRepairMaterial("GF20.00-W-4100MD · B606 OM936",BASE+"gf2000w4100md")
    private val mdCircuit=MiniRepairMaterial("GF20.00-W-0001MD · контур OM936",BASE+"gf2000w0001md")
    private val mdThermostat=MiniRepairMaterial("GF20.10-W-3162MD · термостат OM936",BASE+"gf2010w3162md")
    private val sensor=MiniRepairMaterial("GF20.30-W-1002H · B87",BASE+"gf2030w1002h")
    private val valve=MiniRepairMaterial("GF20.30-W-1001H · Y53",BASE+"gf2030w1001h")
    private val index=MiniRepairMaterial("WIS · индекс насосов и термостатов BM963","https://emdi.app/en/series/963/topics/1/20/10")

    val inletCodes=setOf("611002","611015","611003","611004")
    val outletCodes=setOf("6E0002","6E000E","6E0012","6E0015","6E0003","6E0004")
    val systemCodes=setOf("6E0000","6E001F","6F0013","7B0612","840E1F")
    val levelCodes=setOf("6F0005","B50D02")
    val pressureCodes=setOf("15F0E5","15F0EC","B70D02")
    val valveCodes=setOf("12F0E3","13F0E3","14F0E3","12F0E4","13F0E4","14F0E4","12F0E5","13F0E5")

    data class LeakSpec(val testBar:Double,val minMinutes:Int,val maxMinutes:Int,val allowedDropBar:Double)
    fun leakSpec(series:Int,engine:String):LeakSpec? =
        if(series in setOf(963,964)&&engine in setOf("470.9","471.9","473.9","936.9"))LeakSpec(1.0,5,10,0.0) else null
    data class ThermostatRange(val startC:Int,val fullOpenC:Int)
    fun thermostatRange(series:Int,engine:String):ThermostatRange? =
        if(series in setOf(963,964)&&engine=="936.9")ThermostatRange(83,95) else null
    fun b3hScope(series:Int,options:Set<String>)=series in setOf(963,964)&&"B3H" in options

    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        val checks=mutableListOf<String>()
        val values=mutableListOf<String>()
        val docs=mutableListOf<MiniRepairMaterial>()
        when {
            row.family==BulletinFamily.MB_MP4_MCM && row.code in (inletCodes+outletCodes+systemCodes)->{
                checks+="При перегреве или недостатке ОЖ безопасно остановить двигатель. Не открывать горячую систему; дождаться охлаждения и сброса остаточного давления."
                checks+="OM470.9/471.9/473.9 BM963/964: B607 находится на модуле масла/ОЖ под насосом, B606 измеряет температуру на выходе двигателя. Для OM470/471 B606 расположен спереди на правом коллекторе ОЖ между ГБЦ и охладителем EGR. Оба датчика NTC, но точки измерения различны."
                checks+="MCM использует оба канала для управления вентилятором, а B606 отдельно для расчёта начала и длительности впрыска. При отказе возможны подставные значения и ограничение момента; правдоподобное число на панели не подтверждает исправность датчика."
                when(row.code){
                    in inletCodes,in outletCodes,"7B0612"->checks+="На остывшем двигателе сравнить температурные каналы с окружающей температурой; проверить соответствующий разъём, проводку и характеристику NTC по номеру детали. Не считать высокий сигнал автоматически высокой температурой."
                    "6E001F"->checks+="Проверить правдоподобие обоих каналов, циркуляцию, насос, термостат, воздух в системе и теплообмен. Не устанавливать произвольный допустимый перепад температур."
                    "840E1F"->checks+="При недостаточной температуре для регенерации проверить прогрев и термостат, достоверность B606 и условия разрешения регенерации. Не запускать принудительную регенерацию при неисправности охлаждения."
                    else->checks+="После охлаждения проверить уровень, внешние утечки, циркуляцию и теплообмен. При потере ОЖ без видимых следов проверить ГБЦ и охладитель EGR по применимой процедуре."
                }
                values+="AR20.00-W-1010H, BM963/964 с OM470/471/473/936: контроль герметичности штатной оснасткой при 1,0 бар за 5–10 минут, допустимое падение 0 бар. Это статическое испытание, не рабочее давление; только на остывшей системе специалистом по WIS."
                checks+="OM936.9 BM963/964 имеет отдельное описание B606 и контура; B606 на правом коллекторе спереди. Не переносить двухдатчиковую логику B607 на OM936 без схемы."
                values+="GF20.10-W-3162MD: термостат OM936.9 на модуле масла/ОЖ слева, примерно 83–95 °C по температуре ОЖ на входе. Это диапазон регулирования термостата, не предел перегрева или температура включения вентилятора."
                docs+=listOf(inlet,outlet,logic,leak,mdOutlet,mdCircuit,mdThermostat,index)
            }
            row.family==BulletinFamily.MB_WIS_CPC_2012 && row.code in levelCodes->{
                checks+="B47 — выключатель уровня ОЖ, не датчик температуры B606/B607. На остывшем автомобиле проверить реальный уровень, утечки и изменение статуса B47 в CPC. Не имитировать нормальный уровень перемычкой."
                values+="Статус B47 при фактическом уровне, целостность цепи по VIN. Полярность, распиновка и пороги не подтверждены."
                docs+=leak
            }
            row.family==BulletinFamily.MB_WIS_CPC_2012 && row.code in (pressureCodes+valveCodes)->{
                checks+="Только BM963/964 с опцией B3H (вторичный водяной ретардер). B87 и Y53 расположены на расширительном бачке; CPC A3 получает сигнал давления и управляет впускным и выпускным клапанами Y53. Не путать с датчиком давления масла или рампы."
                checks+="При торможении ретардером часть ОЖ перемещается в ретардер, и давление компенсируется воздухом из контура потребителей. Проверить на остывшей системе утечки, разъёмы, трубопроводы и правдоподобие B87; не подавать воздух напрямую и не выполнять активное торможение для проверки."
                values+="GF20.30-W-1001H: в прогретом описанном B3H давление регулируется по температурной карте CPC в диапазоне 480–1480 мбар. Это рабочая характеристика, не допустимое давление опрессовки, не команда Y53 и не универсальная норма."
                values+="Отдельная статическая проверка AR20.00-W-1010H: 1,0 бар, 5–10 минут, без падения. Точные контакты и электрические параметры по VIN."
                docs+=listOf(sensor,valve,leak,mdCircuit)
            }
            else->return card
        }
        return card.copy(checks=card.checks+checks,measurements=card.measurements+values,
            materials=(card.materials+docs).distinctBy{it.url})
    }
}
