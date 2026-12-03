package ru.traksos.minidiagnostic

// Haldex EB+ Gen2 000700341_GB pages 9–13,17 visually checked 2026-12-03.
// The code table remains scoped to Info Centre 1; AUX function is configurable.
internal object MiniHaldexGen2Repair {
    private const val PDF="https://www.haldex.com/globalassets/europe/61.-documents/ebs-system/000700341_gb.pdf"
    private const val SCOPE="Haldex EB+ Gen2, руководство 000700341_GB; не переносить на другие поколения."
    private val connector=MiniRepairMaterial("Разъёмы блока · стр. 11",PDF+"#page=11")
    private val wiring=MiniRepairMaterial("Электрическая схема 911-440-001 · стр. 12",PDF+"#page=12")
    private val test=MiniRepairMaterial("Контрольные измерения · стр. 17",PDF+"#page=17")
    private val codes9=MiniRepairMaterial("Таблица неисправностей · стр. 9",PDF+"#page=9")
    private val codes10=MiniRepairMaterial("Таблица неисправностей · стр. 10",PDF+"#page=10")
    private val piping=MiniRepairMaterial("Пневмосхема 4S/2M с REV, пример · стр. 13",PDF+"#page=13")
    private const val SAFE="Работы с тормозами — специалистом на зафиксированном прицепе. Не подавать внешнее питание на ЭБУ, не разъединять пневмолинии под давлением."
    private val earth=listOf("Контроль соединения корпуса с шасси по рис. 22: таблица указывает 0 Ом, предел менее 5 Ом. Это проверка связи с шасси, не сопротивление питающей жилы.")
    fun find(code:String,row:DisplayLookup):MiniRepairReference? {
        val m=Regex("S(1A|1B|2A|2B) (CONT|SIGNAL|OUTPUT)").matchEntire(code)
        if(m!=null){
            val channel=m.groupValues[1]
            return MiniRepairReference(SCOPE,"Колёсный датчик канала "+channel+"; ось уточняется по комплектации.",
                listOf(when(m.groupValues[2]){
                    "CONT"->"Искать обрыв и замыкание в отключённом датчике и его жгуте."
                    "SIGNAL"->"Проверить люфт крепления датчика, кронштейн, разъём, импульсное кольцо, положение датчика и изоляцию кабеля."
                    else->"Проверить износ и положение датчика, состояние жгута; сравнить сигнал на стенде."
                },SAFE),
                listOf("Отключённый датчик A–B: более 1,0 и менее 2,4 кОм.",
                    "Сигнал A–B: не менее 0,2 В AC при одном обороте за 2 секунды; только на безопасном стенде."),
                "Датчик → кабель → маркированное гнездо SEN "+channel+" блока; см. рис. 15, 16.",
                listOf(codes9,connector,wiring,test),true)
        }
        if(code.matches(Regex("AUX[1-5]"))){
            return MiniRepairReference(SCOPE,"Выход/вход "+code+"; назначение зависит от конфигурации.",
                listOf("Установить назначение AUX по параметрам прицепа и рис. 15; специалисту проверить подключённое устройство и его кабель.",
                    when(code){
                        "AUX4"->"Возможны контроль износа накладок, вход внешнего сигнала, датчик управляющей линии или высоты; назначение не определять по одному коду."
                        "AUX5"->"Возможны внешний датчик бокового ускорения, внешний вход, датчик управляющей линии или высоты; сверить конфигурацию."
                        else->"Для установленного COLAS или ILAS-E проверить его отдельную обмотку; для других устройств использовать их руководство."
                    },SAFE),
                if(code in listOf("AUX1","AUX2","AUX3"))listOf("Только если к этому выходу подключён именно COLAS или ILAS-E из руководства: отключённая обмотка более 79 и менее 96 Ом. Не применять к другим AUX-устройствам.")else emptyList(),
                "Гнездо "+code+" → внешний жгут. Для COLAS/ILAS-E из рис. 23–26: обычный разъём красный (+), чёрный (−); DIN: B (+), A (−). Только после идентификации устройства.",
                listOf(codes10,connector,wiring,test),true)
        }
        if(code in setOf("PWR ISO7638 FAIL","PWR LO VOLT","PWR HI VOLT")){
            val limits=when(code){
                "PWR LO VOLT"->listOf("Порог DTC данной редакции Gen2: менее 19 В на ЭБУ при включённом соленоиде торможения; не номинальный диапазон.")
                "PWR HI VOLT"->listOf("Порог DTC данной редакции Gen2: более 32 В на ЭБУ; не допустимый рабочий диапазон.")
                else->emptyList()
            }
            return MiniRepairReference(SCOPE,"Питание ЭБУ от ISO 7638.",
                listOf("Проверить питание тягача, штатные предохранители, кабель, контакты и массы; специалисту сопоставить напряжение на ЭБУ с условиями DTC.",SAFE),
                limits+earth,"Проверить цепи питания ISO 7638, контакты 1 и 2; соединение с шасси по рис. 22. Электрическая схема 911-440-001.",
                listOf(codes10,connector,wiring,test),true)
        }
        if(code in setOf("TOWED CAN DEMAND LOSS","TOWED CAN CONTROL LOSS")){
            return MiniRepairReference(SCOPE,"Линия связи тягач–прицеп ISO 11992.",
                listOf("Сопоставить тип разъёма тягача (7 контактов для CAN), питание блоков и состояние соединительного кабеля.",
                    "Проверить соответствующий жгут и сетевой обмен по процедуре изготовителя. Не применять универсальные номиналы терминаторов без сверки топологии.",SAFE),
                emptyList(),"ISO 7638, контакты 6 и 7 → CAN-линия EB+ Gen2, рис. 16; не назначать выводы другого блока по этой схеме.",
                listOf(codes10,connector,wiring),true)
        }
        val eprv=Regex("EPRV (21|22) (HOLD|DUMP) (SC|OC|SC DRIVE|UNSPEC)").matchEntire(code)
        if(eprv!=null){
            val channel=eprv.groupValues[1]
            val part=if(eprv.groupValues[2]=="HOLD")"удержания" else "сброса"
            val focus=when(eprv.groupValues[3]){
                "SC"->"Проверить признаки короткого замыкания."
                "OC"->"Проверить признаки обрыва цепи."
                "SC DRIVE"->"Проверить причину постоянного возбуждения цепи; не активировать клапан вручную."
                else->"Сохранить отчёт и проверить цепь управления по сервисной процедуре."
            }
            return MiniRepairReference(SCOPE,"Соленоид "+part+" давления модулятора "+channel+".",
                listOf(focus,"Определить соответствующий модулятор в сборке EPRV. Внешний жгут проверять только по схеме, внутреннюю цепь — по сервисному руководству.",SAFE),
                emptyList(),null,listOf(codes9,connector,wiring,piping),true)
        }
        if(code.matches(Regex("EPRV (21|22) SLOW REC"))||code=="SLAVE VALVE SLOW REC"){
            return MiniRepairReference(SCOPE,row.component.orEmpty(),
                listOf("Проверить задержку отпускания тормоза, механику колёсного узла, состояние подшипника и пружин.",
                    "Проверить перегибы, засоры и правильность пневмолиний. Сверить, не перепутаны ли каналы датчиков на оси.",SAFE),
                emptyList(),null,listOf(if(code.startsWith("EPRV"))codes9 else codes10,connector,wiring,piping),true)
        }
        val pressure=code.matches(Regex("EPRV (21|22) DEL (SC|OC)"))||
            code in setOf("DEMAND SC","DEMAND OC","RESR SC","RESR OC","SUSP SC","SUSP OC","SUSP OUT OF RANGE","SLAVE SUSP LOW","SLAVE VALVE SENSOR","PNEUMATIC DEMAND LOSS")
        if(pressure){
            val focus=when{
                code.endsWith("SC")->"Проверить соответствующую цепь на замыкание по сервисной процедуре."
                code.endsWith("OC")->"Проверить соответствующую цепь на обрыв по сервисной процедуре."
                else->"Сопоставить фактическое давление с показаниями диагностики на безопасном стенде."
            }
            return MiniRepairReference(SCOPE,row.component.orEmpty(),listOf(focus,
                "Определить датчик/линию по установленной пневматической конфигурации. Не применять сопротивление колёсного датчика к преобразователю давления.",SAFE),
                emptyList(),null,listOf(if(code.startsWith("EPRV")||code.startsWith("DEMAND"))codes9 else codes10,piping),true)
        }
        if(code.startsWith("REV SWITCH ")||code.startsWith("BRK APPLY ")||code in setOf("SLAVE VALVE MODULATOR","SLAVE VALVE CABLE")){
            return MiniRepairReference(SCOPE,row.component.orEmpty(),
                listOf("Сверить точное условие DTC: "+row.condition.orEmpty()+".",
                    "Проверить соответствующий клапан, кабель и пневмолинию по конфигурации; не использовать номиналы COLAS/ILAS-E для внутренних соленоидов EPRV.",SAFE),
                emptyList(),null,listOf(if(code.startsWith("BRK APPLY"))codes9 else codes10,connector,wiring,piping),true)
        }
        if(code=="BRAKE PADS"||code.startsWith("LAT ACC ")){
            val port=if(code=="BRAKE PADS")"AUX4" else "AUX5"
            return MiniRepairReference(SCOPE,row.component.orEmpty(),
                listOf("Сверить установленный датчик, назначение порта и состояние внешнего кабеля. Проверить условие DTC по таблице.",SAFE),
                emptyList(),"Для соответствующего внешнего датчика из рис. 15: "+port+"; сверить реальную конфигурацию.",
                listOf(codes10,connector,wiring),true)
        }
        if(code in setOf("PWR UNSPEC","ECU EE ERR","ECU PARAM ERR","ECU EE UNSPEC")){
            return MiniRepairReference(SCOPE,"Электронный блок EB+ Gen2.",
                listOf("Сохранить коды, проверить питание, соединение корпуса с шасси и конфигурацию. Не заменять и не программировать блок по одной записи.",SAFE),
                earth,null,listOf(codes10,connector,test),true)
        }
        val general=MiniRepairOrientation.reference(SCOPE,row.component,row.condition,row.source)
        return general.copy(materials=(general.materials+connector+wiring+test).distinct())
    }
}
