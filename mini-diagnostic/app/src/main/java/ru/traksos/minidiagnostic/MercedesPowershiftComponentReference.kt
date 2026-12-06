package ru.traksos.minidiagnostic

import java.time.LocalDate

// WIS index applicability is explicit, never infer from registration year or make.
// The selector returns a document candidate, not an electrical pinout.
internal object MercedesPowershiftComponentReference {
    private const val BASE="https://emdi.app/en/documents/"
    private const val INDEX="https://emdi.app/en/series/964/einpas/17/20/1"
    private const val SCOPE="BM963/964 · КПП 715 G5G PowerShift 3, сверить VIN."
    enum class Supplier { WABCO, FESTO }
    data class Circuit(val supplier:Supplier,val generation:Int,val document:String,val scope:String){
        val material get()=MiniRepairMaterial("PowerShift 3 · "+supplier.name+" · "+scope,BASE+document)
    }
    val circuits=listOf(
        Circuit(Supplier.WABCO,1,"pe2621w2101sta","BM963 с 01.06.2013 / BM964 с 01.04.2013, V2A/V2E или V2I/V3K; исключено поколение 5"),
        Circuit(Supplier.FESTO,1,"pe2621w2101stb","BM963 с 01.06.2013 / BM964 с 01.04.2013, V2A/V2E или V2I/V3K; исключено поколение 5"),
        Circuit(Supplier.WABCO,5,"pe2621w2101f","BM963 V2B/V2F / BM964 V2J/V3L с 01.06.2019"),
        Circuit(Supplier.FESTO,5,"pe2621w2101fa","BM963 V2B/V2F / BM964 V2J/V3L с 01.06.2019")
    )
    fun circuit(series:Int,option:String,gearbox:String,shiftOption:String,built:LocalDate?,supplier:Supplier?):Circuit? {
        if(built==null||supplier==null||shiftOption!="G5G"||!gearbox.matches(Regex("715\\.[0-9]{3}")))return null
        val gen=when(series){
            963->when(option){"V2A","V2E"->1;"V2B","V2F"->5;else->return null}
            964->when(option){"V2I","V3K"->1;"V2J","V3L"->5;else->return null}
            else->return null
        }
        val from=if(gen==5)LocalDate.of(2019,6,1) else if(series==963)LocalDate.of(2013,6,1) else LocalDate.of(2013,4,1)
        if(built.isBefore(from))return null
        return circuits.singleOrNull{it.generation==gen&&it.supplier==supplier}
    }
    val diagramIndex=MiniRepairMaterial("WIS · применимость схем по поставщику и дате",INDEX)
    private val tcmDoc=MiniRepairMaterial("WIS GF26.21-W-3002H · TCM, входы и CAN4",BASE+"gf2621w3002h")
    private val positionerDoc=MiniRepairMaterial("WIS GF26.21-W-3001H · Y900, W26.19-1129-81",BASE+"gf2621w3001h")
    private val bearingDoc=MiniRepairMaterial("WIS GF25.20-W-3002H · выжимной механизм, W25.20-1108-76",BASE+"gf2520w3002h")
    private val rangeDoc=MiniRepairMaterial("WIS GF26.19-W-3007H · диапазонный модуль, W26.18-1017-11",BASE+"gf2619w3007h")
    private val speedDoc=MiniRepairMaterial("WIS GF26.19-W-3002H · B18, W26.19-1127-81",BASE+"gf2619w3002h")
    // These are subcomponent identifiers, not ECU terminal numbers.
    val valveNames=mapOf("y1" to "медленное замыкание сцепления","y2" to "медленное размыкание сцепления","y3" to "быстрое замыкание сцепления","y4" to "быстрое размыкание сцепления","y5" to "тормоз промежуточного вала","y6" to "выдвижение делителя","y7" to "втягивание делителя","y8" to "выдвижение цилиндра передачи","y9" to "втягивание цилиндра передачи","y10" to "выдвижение цилиндра выбора","y11" to "втягивание цилиндра выбора","y12" to "втягивание цилиндра диапазона","y13" to "выдвижение цилиндра диапазона")
    val travelNames=mapOf("b1" to "ход делителя","b2" to "ход цилиндра передачи","b3" to "ход цилиндра выбора")
    // Exact literal groups from AD00.19-W-5003-35H, not inferred common pin assignments.
    val supplyGroups=mapOf(
        "01F5E3" to listOf("b1","b2","b3"),"01F5E4" to listOf("b1","b2","b3"),
        "01F6E3" to listOf("y7","y8","y10","y13"),"01F6E4" to listOf("y7","y8","y10","y13"),"01F6E5" to listOf("y7","y8","y10","y13"),
        "02F6E3" to listOf("y6","y9","y12"),"02F6E4" to listOf("y6","y9","y12"),"02F6E5" to listOf("y6","y9","y12"),
        "03F6E3" to listOf("y5","y11"),"03F6E4" to listOf("y5","y11"),"03F6E5" to listOf("y5","y11"),
        "04F6E3" to listOf("y1","y2"),"04F6E4" to listOf("y1","y2"),"04F6E5" to listOf("y1","y2"),
        "05F6E3" to listOf("y3","y4"),"05F6E4" to listOf("y3","y4"),"05F6E5" to listOf("y3","y4"))
    fun supplement(row:TruckBulletinCode,card:MiniRepairReference):MiniRepairReference {
        if(row.family!=BulletinFamily.MB_WIS_TCM_2012)return card
        val d=row.description
        val code=row.code
        fun has(vararg w:String)=w.any{d.contains(it,true)}
        fun token(id:String)=Regex("(?<![A-Z0-9])"+Regex.escape(id)+"(?![A-Z0-9])").containsMatchIn(d)
        val checks=mutableListOf("Документы устройства 2019 года применимы условно к "+SCOPE+" Они не подтверждают применимость DTC 2012 к поколению 5.")
        val values=mutableListOf<String>()
        val links=mutableListOf(diagramIndex,tcmDoc)
        val members=supplyGroups[code]
        if(members!=null){
            checks+="В таблице DTC перечислена общая группа питания: "+members.joinToString(", ")+". До замены отдельного клапана определить общую цепь по схеме и исключить дефект питания или нагрузки; не считать это одновременным отказом всех компонентов."
        }
        if(token("Y900")||members!=null){
            links+=positionerDoc
            val sub=members?:Regex("(?<![A-Za-z0-9])[yb][0-9]+(?![0-9])").findAll(d).map{it.value}.distinct().toList()
            sub.forEach{id->(valveNames[id]?:travelNames[id])?.let{values+="Y900 "+id+" · "+it}}
            if(sub.any{it.startsWith("b")})values+="Встроенные бесконтактные датчики хода позиционера выдают PWM; параметры зависят от исполнения."
            if(sub.any{it in setOf("y1","y2","y3","y4")}){
                checks+="Разделить неисправность клапана и недостаточное перемещение выжимного узла. Проверить фактическое давление подачи, утечки и сигнал B503 штатной диагностикой."
                links+=bearingDoc
            }
            if(sub.any{it=="y12"||it=="y13"})links+=rangeDoc
        }
        if(token("B503")||has("сцеплен","обучение")){
            checks+="Сопоставить команду и фактический ход, состояние пневматического выжимного узла на первичном валу и давление. В Y900 есть защитный клапан от непреднамеренного заполнения воздухом: не обходить его и не выполнять обучение при неисправности."
            links+=bearingDoc
            values+="B503: положение выжимного узла; сравнить каналы b1/b2 из таблицы DTC. Численные допуски хода и PWM по актуальной схеме."
        }
        if(token("B504")||has("диапазонной группы")){
            links+=rangeDoc
            checks+="Диапазонный модуль расположен сзади над выходным фланцем; проверить механический ход и состояние пневмолиний по WIS, не путать соединения."
            values+="Фактическое положение цилиндра и штатное давление; не применять выдуманный допуск."
        }
        if(token("B500")||token("B507")||has("обороты выхода","выход КПП","сигнал скорости","скорость недостоверна")){
            checks+="Установить наличие раздаточной коробки и NMV; B500 — датчик выхода, B507 — датчик NMV. B18 в задней крышке коробки связан с тахографом и не является взаимозаменяемым обозначением B500."
            links+=speedDoc
            values+="Сравнить штатные данные оборотов и скорости с соответствующими источниками. Тахограф и его датчик обслуживает уполномоченная мастерская; не изменять данные пробега или параметры защиты."
        }
        if(has("уклона")){
            checks+="Датчик продольного наклона встроен в A5. Проверить крепление блока, установку и связанный статус CPC, не заменять внешний датчик наугад."
            values+="Сигнал уклона A5 и обработанное значение CPC; сравнивать в неподвижном состоянии по предусмотренной процедуре."
        }
        if(has("CAN")){
            checks+="CAN4 передаёт данные трансмиссии между A5 и блоками силовой линии. CPC A3 относится к поколению 1, A3a CPC5 — к поколению 5; схема должна соответствовать комплектации."
        }
        if(code in setOf("16F6E3","16F6E4","16F6E5","1FF6E3","1FF6E4","1FF6E5")){
            checks+="Источник указывает выход low-side с буквенным именем. Установить назначение по конкретной схеме; не приравнивать его к Y900 y8/y9 по сходству названия. Не замыкать вывод на питание или массу."
            values+="Состояние выходной цепи и штатная команда по точному исполнению."
        }
        if(code in setOf("00F3EE","03F3EE","4FF3EE")){
            checks+="При ошибке авторизации обращаться в уполномоченный сервис с подтверждением владения. Не обходить разрешение движения и не изменять ключевые данные."
            when(code){"00F3EE"->values+="Условие DTC: проверка разрешения движения не завершилась за 10 с.";"4FF3EE"->values+="Условие DTC: проверка разрешения движения не завершилась за 120 с."}
        }
        return card.copy(checks=(card.checks+checks).distinct(),measurements=(card.measurements+values).distinct(),
            materials=(card.materials+links).distinctBy{it.url})
    }
}
