package ru.traksos.minidiagnostic

// Component documentation, not a DTC table or a proof of ECU/vehicle compatibility.
// GF documents were checked as text; illustrations referenced by WIS have not been inspected.
internal object MercedesEngineComponentReference {
    private const val BASE="https://emdi.app/en-us/documents/"
    private const val SCOPE="BM963/964, OM470.9/471.9/473.9; verify engine and VIN."
    data class Component(val id:String,val name:String,val scope:String,val location:String,val technology:String,
        val check:String,val measurement:String,val document:String,val figure:String) {
        val material get()=MiniRepairMaterial("WIS · "+id+" · "+name+" · "+figure,BASE+document)
    }
    private fun c(id:String,name:String,location:String,technology:String,check:String,measurement:String,doc:String,fig:String,scope:String=SCOPE)=
        Component(id,name,scope,location,technology,check,measurement,doc,fig)
    private const val NTC="NTC: сопротивление уменьшается при нагреве. Точная таблица Ом/°C по номеру детали; в документе не приведена."
    private const val FIVE="Номинальное питание электроники 5 В DC от MCM A4. Сигнал и допуски по схеме и артикулу; не подавать внешнее питание."
    val entries=listOf(
        c("B600","Датчик положения коленвала","Слева на корпусе привода ГРМ","Индуктивный, катушка и постоянный магнит",
            "Осмотреть крепление и задающий элемент; сравнить осциллограмму при прокрутке с эталоном. Не применять нормы активного Hall-датчика.",
            "Задающие пазы маховика расположены с шагом 6°, опорный промежуток 18°. Это геометрия, не допуск фаз. Сопротивление, зазор и амплитуда не указаны.",
            "gf0320w4100h","W07.04-1073-12"),
        c("B601","Датчик положения распредвала","На раме распредвала возле рампы, на уровне цилиндра 6","Активный Hall",
            "Проверить штатное питание и переключающийся сигнал, сравнить с CKP. Не проверять активную электронику по сопротивлению катушки.",
            "Сигнал позволяет определить такт сжатия цилиндра 1. При отказе CKP может использоваться резервный режим; это не подтверждает исправность CKP. Напряжение и фазовые допуски по схеме.",
            "gf0520w4105h","W05.20-1035-06"),
        c("B602","Датчик температуры топлива (ранний OM471)","Слева на картере, на модуле топливного фильтра","NTC",
            "Сверить холодное показание с фактической температурой. Проверить разъём и жгут; не разбирать топливную систему под давлением.",NTC,
            "gf4750w4100h","W47.50-1010-12","BM963/964 OM471.9 до конечного номера двигателя 032690 включительно."),
        c("B602","Датчик температуры топлива (другая редакция)","На фланце подачи топлива насоса высокого давления","NTC",
            "Определить модификацию до поиска датчика. Сопоставить температуру топлива с фактической; не вскрывать насос или высоконапорные трубки для проверки.",NTC,
            "gf4750w4100hc","W47.50-1020-06","BM963/964 OM470.9, OM473.9, OM471.9 от конечного номера двигателя 032691."),
        c("B638","Датчик давления модуля топливного фильтра (ранний OM471)","Слева на картере, на модуле фильтра","Полупроводниковый датчик давления с электроникой",
            "Проверить фильтр, подачу, жгут и фактическое давление низкой стороны по процедуре изготовителя. Не путать с датчиком рампы B622.",FIVE,
            "gf4750w4110h","W47.50-1009-06","BM963/964 OM471.9 до конечного номера двигателя 032690 включительно."),
        c("B638","Датчик давления модуля топливного фильтра (другая редакция)","На модуле топливного фильтра","Полупроводниковый датчик давления с электроникой",
            "Разделить засорение фильтра, нарушение подачи и электрический отказ. Проверить реальные данные штатным оборудованием.",FIVE,
            "gf4750w4110hc","W47.50-1019-12","BM963/964 OM470.9, OM473.9, OM471.9 от конечного номера двигателя 032691."),
        c("B622","Датчик давления рампы","В передней части топливной рампы","Тензорезистивный датчик с усилением сигнала",
            "Сопоставить заданное и фактическое давление штатной диагностикой; не ослаблять трубки и не снимать датчик под давлением.",FIVE,
            "gf0704w6253h","W07.04-1080-05 / W07.04-1071-01"),
        c("B606","Температура ОЖ на выходе двигателя","OM470.9/471.9: спереди на коллекторе ОЖ справа, между головкой и охладителем EGR","NTC",
            "При перегреве остановить двигатель безопасно. После остывания проверить уровень и сопоставить показания с независимым измерением. Для OM473 уточнить расположение.",NTC,
            "gf2000w4100h","W07.04-1097-06 / W07.04-1078-06"),
        c("B608","Давление и температура наддува","На трубопроводе наддува слева двигателя","Два электрически независимых измерительных элемента",
            "Разделить неисправность давления и температуры. Проверить тракт наддува и сравнить каналы. При остановленном двигателе сравнить абсолютное давление с атмосферным.",
            "Канал давления: "+FIVE+" Канал температуры: "+NTC,
            "gf0941w4130h","W07.04-1072-12"),
        c("B611","Температура воздуха после фильтра","Во впускном патрубке между фильтром и турбокомпрессором","NTC",
            "Проверить только при наличии M5Z Euro VI. Осмотреть патрубок, разъём и сопоставить с температурой воздуха. Не подменять датчиком B608.",NTC,
            "gf0920w4010h","W09.20-1004-06","BM963/964 OM470.9/471.9/473.9 с кодом M5Z Euro VI."),
        c("B617","Температура воздуха в коллекторе","В средней части корпуса наддувочного коллектора","NTC",
            "Сопоставить показание с B608 и условиями работы EGR; проверить разъём, посадку и проводку.",NTC,
            "gf0941w4125h","W09.41-1059-06"),
        c("B621","Перепад давления EGR","Спереди двигателя, на трубопроводе рециркуляции","Мембранный датчик с двумя камерами и аналоговым выходом",
            "После остывания проверить каналы измерения, уплотнения, разъём и правдоподобие перепада. Не менять местами каналы и не отключать EGR.",
            "Перепад давления и штатный аналоговый сигнал. Питание и численные пределы в проверенном описании не приведены.",
            "gf1420w1004h","W14.20-1023-76 / W14.20-1024-81","BM963/964 OM470.9/471.9; документ не подтверждает OM473."),
        c("B44","Датчик педали акселератора","На педали в передней правой части пространства ног водителя","Два Hall-элемента с противофазными PWM-сигналами",
            "Сравнить оба канала, плавность и возврат. Не имитировать педаль перемычкой; не проверять по нормам двух аналоговых потенциометров.",
            "Скважность и согласованность двух PWM-каналов; частота и численные пределы по схеме конкретного исполнения.",
            "gf3020w2012h","W30.20-1005-06","BM963/964; описание 2012 года указывает A3 CPC. Применимость к A3a CPC5 требует проверки.")
    )
    fun fuelVariant(id:String,engineFamily:String,endNumber:Int?):Component? {
        if(id !in setOf("B602","B638"))return null
        val early=when(engineFamily){
            "470.9","473.9"->false
            "471.9"->if(endNumber!=null&&endNumber>0)endNumber<=32690 else return null
            else->return null
        }
        return entries.singleOrNull{it.id==id&&(it.scope.contains("до конечного")==early)}
    }
    fun candidate(maker:String?,model:String?)=maker=="Mercedes-Benz"&&model in setOf("Actros 4","Actros 5","Actros","Actros L","Arocs","Antos")
    // Exact component tokens only. Do not equate any B-number from another ECU family.
    fun forRow(row:TruckBulletinCode):List<Component> {
        val text=row.description
        val ids=Regex("(?i)(?<![A-Z0-9])B[0-9]+(?![A-Z0-9])").findAll(text).map{it.value.uppercase(java.util.Locale.ROOT)}.toMutableSet()
        when(row.family){
            BulletinFamily.MB_MP4_MCM->{
                ids.remove("B44")
                if(row.code=="7C0202")ids+=setOf("B600","B601")
                if(row.code in setOf("35040E","35041F","9D000A","9D0010","9D0012","A40002","A70207"))ids+=setOf("B622","B638")
                if(row.code=="AE0000")ids+="B602"
            }
            BulletinFamily.MB_WIS_CPC_2012->{ids.retainAll(setOf("B44"))}
            else->return emptyList()
        }
        return entries.filter{it.id in ids}
    }
    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        val components=forRow(row)
        if(components.isEmpty())return MercedesCoolantReference.supplement(row,MercedesTimingReference.supplement(row,MercedesLubricationReference.supplement(row,MercedesAirEgrReference.supplement(row,MercedesCommonRailReference.supplement(row,MercedesCoolingReference.supplement(row,card))))))
        val checks=components.map{"Условно, "+it.id+" ("+it.scope+"): "+it.location+". "+it.check}
        val values=components.map{it.id+" · "+it.technology+". "+it.measurement+" Применимость: "+it.scope}
        return MercedesCoolantReference.supplement(row,MercedesTimingReference.supplement(row,MercedesLubricationReference.supplement(row,MercedesAirEgrReference.supplement(row,MercedesCommonRailReference.supplement(row,MercedesCoolingReference.supplement(row,card.copy(checks=card.checks+checks,measurements=card.measurements+values,
            materials=(card.materials+components.map{it.material}).distinctBy{it.url})))))))
    }
    val networkMaterials=listOf(
        MiniRepairMaterial("WIS · двигатель 470.9/471.9/473.9, поколение 5; схемы W07.16-A008-79/A009-79",BASE+"gf0716w000301hf"),
        MiniRepairMaterial("WIS · PowerShift 3 G5G, поколение 5; схемы W26.00-A000-79/A001-79","https://emdi.app/en/documents/gf2621w000201f"),
        MiniRepairMaterial("WIS · CPC A3, лист 1, поколение 5",BASE+"pe3035w2002f"),
        MiniRepairMaterial("WIS · CPC A3, лист 2, поколение 5",BASE+"pe3035w2002fa"),
        MiniRepairMaterial("WIS · CPC5 A3a, лист 2, поколение 5",BASE+"pe3035w2002fc")
    )
    fun networkCandidate(maker:String?,model:String?)=maker=="Mercedes-Benz"&&model in setOf("Actros 5","Arocs","Actros L")
}
