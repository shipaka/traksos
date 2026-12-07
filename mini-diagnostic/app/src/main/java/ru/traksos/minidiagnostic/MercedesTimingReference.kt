package ru.traksos.minidiagnostic

// Existing display-code enrichment; no live command or timing calibration.
internal object MercedesTimingReference {
    private const val BASE="https://emdi.app/en-us/documents/"
    private val crank=MiniRepairMaterial("GF03.20-W-4100H · B600",BASE+"gf0320w4100h")
    private val cam=MiniRepairMaterial("GF05.20-W-4105H · B601",BASE+"gf0520w4105h")
    private val sync=MiniRepairMaterial("GF07.00-W-3002H · определение такта сжатия",BASE+"gf0700w3002h")
    private val tdc=MiniRepairMaterial("AR07.16-W-1005-02H · ВМТ и фиксация",BASE+"ar0716w100502h")
    private val camIndex=MiniRepairMaterial("WIS · индекс ГРМ BM963, AR05.20-W-6290H/0001MD","https://emdi.app/en/series/963/topics/1/5/20")
    private val md=MiniRepairMaterial("GF07.16-W-0003MD · управление OM936",BASE+"gf0716w0003md")
    private val mdIndex=MiniRepairMaterial("GF07.16-W-2023MDF · ссылки на компоненты OM936",BASE+"gf0716w2023mdf")
    private val brake=MiniRepairMaterial("GF14.15-W-3000H · Y624/Y625",BASE+"gf1415w3000h")
    private val mcm=MiniRepairMaterial("GF07.08-W-4110H · MCM",BASE+"gf0708w4110h")

    val crankCodes=setOf("7C0201","7C0202","7C0203","7C0204","7C0208","7C020A","7C020B")
    val camCodes=setOf("D30208","D3020A","D3020B","D3020E")
    val actuatorCodes=setOf("2DF0E2","2DF0EA","1DF0E3","1DF0E4","1DF0E5")
    val brakeCodes=setOf("42F0EE","42F0FF","43F0EE","43F0FF","580403","580404","580405","080201","080212","300403","300404","300405","310403","310404","310405")

    data class Pattern(val crankPitchDeg:Int,val crankGapDeg:Int,val camRegularGrooves:Int,val camPitchDeg:Int,val extraCamGroove:Boolean)
    fun pattern(series:Int,engine:String):Pattern? =
        if(series in setOf(963,964)&&engine in setOf("470.9","471.9","473.9"))Pattern(6,18,12,30,true) else null
    fun brakeValveGroups(series:Int,engine:String,options:Set<String>):Map<String,String>? =
        if(pattern(series,engine)!=null&&options.intersect(setOf("M5U","M5V")).size==1)
            mapOf("Y624" to "1–3","Y625" to "4–6") else null

    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        if(row.family!=BulletinFamily.MB_MP4_MCM)return card
        val checks=mutableListOf<String>()
        val values=mutableListOf<String>()
        val docs=mutableListOf<MiniRepairMaterial>()
        when(row.code){
            in crankCodes,in camCodes->{
                checks+="Подтвердить OM470.9/471.9/473.9 BM963/964. B600 — пассивный индуктивный датчик на левой стороне корпуса ГРМ, B601 — активный Hall на раме распредвала возле шестого цилиндра. Не проверять оба одинаковой методикой."
                checks+="Сохранить данные прокрутки и статус синхронизации. Проверить разъёмы, жгут, посадку и механические повреждения задающих элементов. Для B600 сравнить переменный сигнал при штатной прокрутке; для B601 — питание и переключающийся сигнал по подтверждённой схеме. Не подавать внешнее питание на неизвестные выводы."
                checks+="При наличии сигнала, но отсутствии синхронизации, сопоставить обе осциллограммы с заводским эталоном именно этого исполнения. Исключить ошибку установки ГРМ после ремонта и неверную полярность цепи; не переставлять провода наугад."
                if(row.code=="7C0202")checks+="Проверить оба канала до замены датчиков. При необходимости специалист проверяет механическую установку ВМТ по AR07.16-W-1005-02H со штатным приспособлением; исключить запуск и удалить фиксатор до пуска."
                checks+="В описанной системе после определения такта первого цилиндра расчёт ведётся преимущественно по B600; при отказе B600 предусмотрен резервный расчёт по B601. Возможность запуска не доказывает исправность обоих датчиков."
                values+="GF03.20-W-4100H и GF07.00-W-3002H: угловой шаг маховика 6°, контрольный промежуток 18°; на впускном распредвале 12 регулярных меток с шагом 30° и отдельная метка такта сжатия. Это геометрия, не допустимая ошибка фаз и не процент синхронизации."
                values+="Амплитуда B600 зависит от оборотов и зазора; точное сопротивление, зазор, питание B601 и взаимное положение фронтов не установлены просмотренными GF. Не переносить на OM936."
                docs+=listOf(crank,cam,sync,tdc,camIndex)
            }
            in actuatorCodes->{
                checks+="Y635 указан как электромагнит регулятора распредвала в системе управления OM936. Подтвердить точное исполнение двигателя и наличие узла, не применять к нему геометрию OM470/471/473."
                checks+="Разделить электрический отказ цепи и отклонение механизма; проверить разъём, питание и проводку по VIN, сохранить данные команды и фактического состояния. Не подавать питание непосредственно на клапан и не переставлять ГРМ по одному коду."
                values+="GF05.20-W-2110MD указан в обзоре OM936, но полный текст недоступен. Характеристика тока, сопротивление, ход и условия регулирования не подтверждены."
                docs+=listOf(md,mdIndex,camIndex)
            }
            in brakeCodes->{
                checks+="При отказе моторного тормоза не рассчитывать на его эффективность; обеспечить безопасную остановку штатными тормозами. Не выполнять дорожные или принудительные исполнительные тесты на неподготовленном автомобиле."
                if(row.code.startsWith("58")){
                    checks+="Y637 относится к моторному тормозу OM936 согласно GF07.16-W-0003MD. Не переносить на него схему Y624/Y625. Подтвердить цепь и условия разрешения по VIN; подробное описание GF14.15-W-3000MD не проверено."
                    docs+=listOf(md,mdIndex)
                }else{
                    checks+="GF14.15-W-3000H: OM470.9/471.9/473.9 BM963/964 с M5U или M5V. Y624 расположен в передней опоре коромысел, Y625 — в задней; клапаны управляют подачей масла к тормозным гидроэлементам групп 1–3 и 4–6."
                    checks+="Проверить запрос от CPC, условия разрешения MCM, состояние смазки и связанные ошибки. При электрических кодах проверить цепь конкретного клапана; при механическом отказе — гидроэлементы и клапанный механизм по WIS. Обозначение ряда в DTC не считать подтверждённым номером цилиндра без схемы."
                    values+="Состояние запроса и ступени, масло/температура, параметры MCM; для максимальной ступени учитывается управление наддувом и EGR. Точные электрические и гидравлические нормы по исполнению."
                    docs+=listOf(brake,mcm)
                }
                values+="Номера контактов, сопротивление катушки и условия испытания только по точному номеру блока и двигателя."
            }
            else->return card
        }
        return card.copy(checks=card.checks+checks,measurements=card.measurements+values,
            materials=(card.materials+docs).distinctBy{it.url})
    }
}
