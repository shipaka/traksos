package ru.traksos.minidiagnostic

// W36: exact existing MCM display-code enrichment, not a live test procedure.
internal object MercedesLubricationReference {
    private val pressureTest=MiniRepairMaterial("AR18.00-W-1250H · BE18.00-N-1001-01Q · контроль давления масла","https://emdi.app/fi/documents/ar1800w1250h")
    private val circuit=MiniRepairMaterial("GF18.00-W-0001H · масляный контур OM471.9 BM963","https://emdi.app/zh-tw/documents/gf1800w0001h")
    private val schematic=MiniRepairMaterial("GF18.00-W-0001-01H · обозначения масляной схемы","https://emdi.app/zh-tw/documents/gf1800w000101h")
    private val pressureSensor=MiniRepairMaterial("GF18.40-W-2010H · B604","https://emdi.app/zh-tw/documents/gf1840w2010h")
    private val levelSensor=MiniRepairMaterial("GF18.40-W-4117H · B605","https://emdi.app/fi/documents/gf1840w4117h")
    private val pump=MiniRepairMaterial("GF18.10-W-4000H · масляный насос","https://emdi.app/zh-tw/documents/gf1810w4000h")
    private val module=MiniRepairMaterial("GF18.20-W-4100H · модуль масла и ОЖ","https://emdi.app/zh-tw/documents/gf1820w4100h")
    private val thermostat=MiniRepairMaterial("GF18.30-W-2020H · масляный термостат","https://emdi.app/zh-tw/documents/gf1830w2020h")
    private val mcm=MiniRepairMaterial("GF07.08-W-4110H · MCM A4","https://emdi.app/en-us/documents/gf0708w4110h")
    private val mdIndex=MiniRepairMaterial("OM936 · указатель AR18.00-W-1250MD (текст процедуры не проверен)","https://emdi.app/en/series/936/topics/1/18/0")

    val pressureCodes=setOf("640001","640002","640003","640004","64000A","640011")
    val levelCodes=setOf("620000","620001","620002","620004","620005","62000D","AF0002","AF000E","AF0003","AF0004")
    val temperatureCodes=setOf("AF0000","AF000F","AF001F")

    data class PressurePoint(val rpm:Int,val minimumBar:Double)
    data class PressureSpec(val oilTempMinC:Int,val oilTempMaxC:Int,val points:List<PressurePoint>,val material:MiniRepairMaterial)
    fun pressureSpec(series:Int,engine:String):PressureSpec? {
        if(series !in setOf(963,964))return null
        val high=when(engine){"470.9"->2.8;"471.9","473.9"->3.3;else->return null}
        return PressureSpec(80,100,listOf(PressurePoint(500,0.6),PressurePoint(1100,1.8),PressurePoint(1800,high)),pressureTest)
    }
    fun pressureDocument(series:Int,engine:String):String? {
        if(pressureSpec(series,engine)!=null)return "AR18.00-W-1250H"
        if(series in setOf(963,964)&&engine=="936.9")return "AR18.00-W-1250MD (индекс; нормы не проверены)"
        return null
    }

    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        if(row.family!=BulletinFamily.MB_MP4_MCM)return card
        val checks=mutableListOf<String>()
        val values=mutableListOf<String>()
        val docs=mutableListOf<MiniRepairMaterial>()
        when(row.code){
            in pressureCodes->{
                checks+="При предупреждении о низком давлении или защите двигателя безопасно остановить двигатель. Не прогревать и не раскручивать двигатель с подозрением на отсутствие смазки. Измерение на работающем двигателе только специалистом после проверки возможности безопасного запуска."
                checks+="GF18.40-W-2010H для OM471.9 BM963: B604 в картере под насосом ОЖ, мембранный тензодатчик с электроникой, питание 5 В от MCM. Сверить питание, массу и сигнал по VIN; не подавать 24 В и не принимать сопротивление датчика за механическое давление."
                checks+="AR18.00-W-1250H: точка контрольного измерения — резьбовая пробка картера рядом с B604. Использовать штатный адаптер 541 589 00 91 00 и прибор 123 589 04 21 00 либо одобренный эквивалент по процедуре. Сравнить независимое измерение с MCM."
                checks+="Если давление действительно низкое, проверить уровень/состояние масла и фильтр, затем маслоприёмник, насос, регулятор и внутренние утечки по заводским процедурам. У описанного OM471.9 насос находится в поддоне со стороны отбора мощности двигателя; различать регулирующий и предохранительный клапаны."
                values+="AR18.00-W-1250H, BM963/964 OM470.9/471.9/473.9, масло 80–100 °C: минимум 0,6 бар при 500 об/мин, 1,8 бар при 1100 об/мин; при 1800 об/мин OM470.9 — 2,8 бар, OM471.9/473.9 — 3,3 бар. Не нормы прокрутки, холодного двигателя или OM936."
                values+="GF18.10-W-4000H, OM471.9 BM963 (2011): предохранительный клапан насоса открывается выше 10 бар; это защитная характеристика, не целевое давление."
                docs+=listOf(pressureTest,pressureSensor,circuit,schematic,pump,mdIndex)
            }
            in levelCodes->{
                checks+="Сначала проверить фактический уровень по инструкции на ровной площадке при предусмотренных условиях. Не доливать масло только по электронному показанию: высокий уровень тоже опасен."
                checks+="GF18.40-W-4117H (OM471.9 BM963, 2011): B605 установлен справа, входит сверху в поддон. Измерительная проволока с резистивной цепью определяет уровень; NTC на конце зонда измеряет температуру."
                checks+="В описанной конструкции MCM подаёт измерительное напряжение для уровня с интервалом 6 секунд после включения зажигания. Не трактовать импульсное измерение как обрыв постоянного питания. Не применять эту схему к B605a или другим исполнениям без подтверждения."
                if(row.code=="62000D")checks+="Сверить конфигурацию датчика, поддона и параметризацию MCM; изменение параметров только штатной сервисной процедурой."
                values+="Фактический уровень, показание и температура B605; характеристики сопротивления, амплитуда измерительного импульса и номера контактов по точному номеру датчика. Номиналы в просмотренном GF не приведены."
                docs+=listOf(levelSensor,circuit,mcm)
            }
            in temperatureCodes->{
                checks+="При опасном перегреве масла остановить двигатель. После охлаждения проверить уровень и состояние масла, ОЖ, охлаждение двигателя и показания B605; отличить реальный перегрев от недостоверного измерения."
                checks+="Для OM471.9 BM963 (GF18.40-W-4117H) температурный элемент B605 — NTC: сопротивление снижается при нагреве. Точная кривая R/T не подтверждена."
                checks+="На описанном OM471.9 BM963 слева расположен модуль масла/ОЖ, содержащий фильтр, масляный термостат и теплообменник. При подтверждённом перегреве проверить их по заводской процедуре, а не заменять B605 автоматически."
                values+="GF18.20-W-4100H / GF18.30-W-2020H (2011): в описании при 115 °C масляный термостат закрывает обход теплообменника. Это характеристика маршрута масла, не универсальный порог аварии MCM."
                values+="Сравнить температуру масла, ОЖ, нагрузку и параметры охлаждения; точные аварийные пороги по номеру двигателя и ПО."
                docs+=listOf(levelSensor,module,thermostat,circuit)
            }
            else->return card
        }
        return card.copy(checks=card.checks+checks,measurements=card.measurements+values,
            materials=(card.materials+docs).distinctBy{it.url})
    }
}
