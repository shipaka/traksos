package ru.traksos.minidiagnostic

// Own troubleshooting orientation. Exact OEM source scope retained; no invented numeric limits.
internal object MercedesWis2012Repair {
    private const val BASE="https://emdi.app/en/documents/"
    private val tcmScope="Только BM963/964 с подтверждённой применимостью WIS 2012. Описание компонентов ниже — отдельно КПП 715 G5G (PowerShift 3); сверить по VIN."
    private val cpcScope="Только A3 CPC, BM963/964, WIS 2012. Не CPC5 A3a; наличие датчиков зависит от комплектации."
    private data class Component(val label:String,val location:String,val signal:String,val check:String,val doc:String)
    private val components=mapOf(
        "B501" to Component("B501 · обороты основного вала","Слева в средней части картера КПП.","Активный Hall; обороты и направление.","Сравнить обороты и направление с фактическим режимом КПП; не проверять активный датчик как пассивную катушку.","gf2619w3004h"),
        "B502" to Component("B502 · обороты промежуточного вала","Справа в средней части картера КПП.","Активный Hall; обороты.","Сравнить показание со связанными валами, осмотреть жгут и посадку датчика.","gf2619w3003h"),
        "B503" to Component("B503 · ход сцепления","На центральном пневматическом выжимном узле.","Бесконтактный датчик; PWM.","Сопоставить оба канала, положение сцепления и механический ход; не выполнять обучение при активных электрических ошибках.","gf2519w3001h"),
        "B504" to Component("B504 · ход диапазонной группы","На модуле диапазона в задней части КПП.","Положение цилиндра через толкатель.","Сравнить выбранный и фактический диапазон; исключить заедание и неисправность пневмопривода.","gf2619w3006h"),
        "B505" to Component("B505 · температура масла КПП","Слева, средняя часть картера КПП.","NTC, разъём 3 контакта. Сопротивление снижается при нагреве.","На холодной КПП сопоставить показание с температурой окружающей среды; сверить характеристику NTC по номеру детали.","gf2619w3001h"),
        "Y900" to Component("Y900 · позиционер КПП","Слева на картере КПП вместе с A5.","Датчики хода b1 (делитель), b2 (передача), b3 (выбор); электропневматические клапаны y1–y13.","Проверить давление подачи по WIS, состояние жгута, команду и фактическое положение; не подавать питание на клапаны напрямую.","gf2621w3002h"),
        "A5" to Component("A5 · TCM","Слева на КПП вместе с Y900.","X1 — связь с автомобилем; X2 — с КПП; CAN 4.","Проверить питание, массу и состояние связи по соответствующей схеме, до решения о замене блока.","gf2621w3002h")
    )
    private val cpcDoc=MiniRepairMaterial("CPC A3/A3a: устройство и расположение",BASE+"gf3035w4105h")
    private val tcmDoc=MiniRepairMaterial("TCM A5: устройство, расположение и X1/X2",BASE+"gf2621w3002h")
    private val wiringWabco=MiniRepairMaterial("Схема PowerShift 3 · Wabco, с 01.06.2019",BASE+"pe2621w2101f")
    private val wiringFesto=MiniRepairMaterial("Схема PowerShift 3 · Festo, с 01.06.2019",BASE+"pe2621w2101fa")
    private val earlierWabco=MiniRepairMaterial("Схема PowerShift 3 · ранняя Wabco",BASE+"pe2621w2101sta")
    private val earlierFesto=MiniRepairMaterial("Схема PowerShift 3 · ранняя Festo",BASE+"pe2621w2101stb")
    private val cpcNames=mapOf("B44" to "датчик педали акселератора","B47" to "выключатель уровня ОЖ","B48" to "датчик воздушного фильтра","B87" to "датчик давления ОЖ (B3H)","B28" to "датчик хода сцепления (G5H)","B29" to "обороты промежуточного вала (G5H)","B79" to "температура масла КПП (G5H)","Y36" to "клапан делителя (G5H)","Y37" to "клапан помощи переключения (G5H)","Y53" to "клапан давления ОЖ (B3H)","S23" to "правый многофункциональный рычаг","A54" to "нижние жалюзи радиатора (M7K)","A55" to "верхние жалюзи радиатора (M7K)","G2" to "генератор","S24" to "переключатель делителя","S28" to "выключатель нейтрали","S29" to "выключатель заднего хода","S27" to "выключатель стоп-сигнала")
    private fun token(text:String,id:String)=Regex("(?<![A-Z0-9])"+Regex.escape(id)+"(?![A-Z0-9])").containsMatchIn(text)
    fun reference(row:TruckBulletinCode):MiniRepairReference? {
        val tcm=row.family==BulletinFamily.MB_WIS_TCM_2012
        if(!tcm && row.family!=BulletinFamily.MB_WIS_CPC_2012)return null
        val d=row.description
        val found=if(tcm)components.filterKeys{token(d,it)}.values.toList() else emptyList()
        val names=if(tcm)emptyList() else cpcNames.filterKeys{token(d,it)}.map{it.key+" · "+it.value}
        val checks=mutableListOf("Сохранить код целиком, статус, VIN, номер блока и ПО. Подтвердить редакцию WIS.")
        val measurements=mutableListOf<String>()
        val links=mutableListOf(MiniRepairMaterial("Таблица кодов WIS 2012",row.source))
        var wiring:String?=null
        if(tcm){
            checks+="Зафиксировать автомобиль, исключить самопроизвольное переключение. Не работать под неподпёртой машиной; не разбирать пневмосистему под давлением."
            links+=listOf(tcmDoc,wiringWabco,wiringFesto,earlierWabco,earlierFesto)
            wiring="У A5 X1 подключается к автомобилю, X2 — к трансмиссии. Выбрать схему по VIN, Wabco/Festo, дате и исполнению. Пины, цвета и допуски не перенесены."
            found.forEach { c->checks+=c.check;measurements+=c.signal;links+=MiniRepairMaterial(c.label,BASE+c.doc) }
            if(d.contains("Y900")){
                val map=mapOf("y1" to "медленное замыкание сцепления","y2" to "медленное размыкание сцепления","y3" to "быстрое замыкание сцепления","y4" to "быстрое размыкание сцепления","y5" to "тормоз промежуточного вала","y6" to "выдвижение делителя","y7" to "втягивание делителя","y8" to "выдвижение цилиндра передачи","y9" to "втягивание цилиндра передачи","y10" to "выдвижение цилиндра выбора","y11" to "втягивание цилиндра выбора","y12" to "втягивание цилиндра диапазона","y13" to "выдвижение цилиндра диапазона")
                val ids=d.substringAfter("Y900").substringBefore(":").split("/").map{it.trim()}
                ids.forEach{id->map[id]?.let{measurements+="Y900 "+id+" · "+it}}
            }
            if(d.contains("Сцепление",true)||d.contains("Обучение",true)){
                checks+="Проверить связанные коды B503, давление воздуха, механический ход и износ. Обучение — только после устранения причины и по штатной процедуре."
            }
        }else{
            links+=cpcDoc
            wiring="A3 CPC располагается в электронном отсеке со стороны пассажира. Схемы для A3 и A3a различаются; выбранный VIN обязателен."
            val pin=Regex("A3\\.X[0-9]+\\.[0-9]+/[0-9]+").find(d)?.value
            if(pin!=null)wiring+=" В тексте DTC указан "+pin+"; назначение контакта и вид разъёма требуют отдельной схемы."
            if(token(d,"B44")||d.contains("Педаль газа",true)){
                checks+="Сравнить плавность и согласованность каналов педали и возврат в исходное положение. Проверять питание, массу и сигнальные цепи по схеме B44."
                measurements+="Положение педали и согласованность двух каналов; электрические пределы не подтверждены."
            }
            if(names.any{it.startsWith("B28")||it.startsWith("B29")||it.startsWith("B79")||it.startsWith("Y36")||it.startsWith("Y37")})checks+="Сверить опцию G5H (механическая КПП); не подменять эти компоненты деталями PowerShift."
            if(token(d,"B87")||token(d,"Y53"))checks+="Проверить опцию B3H, охлаждение только после остывания. Не открывать горячую систему."
            if(token(d,"A54")||token(d,"A55"))checks+="Сверить опцию M7K; осмотреть жалюзи при безопасно выключенном двигателе и исключённом запуске."
        }
        if(d.contains("CAN",true)||d.contains("LIN",true))checks+="Проверить доступность указанного блока, питание/массу, топологию и сеть по схеме; не переносить нормы CAN на LIN."
        if(d.contains("КЗ")||d.contains("обрыв",true))checks+="На обесточенной изолированной цепи по подтверждённой схеме проверить целостность и межпроводные замыкания; не подавать питание на неизвестные контакты."
        if(d.contains("клемма",true)||d.contains("напряжение",true)||d.contains("питание",true))checks+="Проверить АКБ, предохранители и падение напряжения под нагрузкой на подтверждённых цепях; допуск по конкретному ЭБУ."
        if(checks.size<=2)checks+="Проверить соответствующий компонент, связанные ошибки, конфигурацию и фактические данные; не менять блок по одному коду."
        if(measurements.isEmpty())measurements+="Числовые допуски и метод измерения требуют актуальной VIN-специфичной WIS."
        val place=(found.map{it.label+": "+it.location}+names).joinToString("\n").ifBlank{if(tcm)"A5 / соответствующий узел трансмиссии" else "A3 / соответствующий компонент"}
        return MiniRepairReference(if(tcm)tcmScope else cpcScope,place,checks,measurements,wiring,links.distinctBy{it.url},false)
    }
}
