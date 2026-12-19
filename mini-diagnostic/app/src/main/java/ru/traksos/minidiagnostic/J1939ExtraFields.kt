package ru.traksos.minidiagnostic

/** Normalized payload only. No transport decisions or lamp-to-DTC conversion. */
internal object J1939ExtraFields {
    data class Field(val pgn:Int, val spn:Int, val name:String, val first:Int, val size:Int,
                     val decode:(List<Int>)->String) {
        fun value(bytes:List<Int>):String {
            val end=first-1+size
            if(bytes.size<end) return "Нужен байт $end"
            val part=bytes.subList(first-1,if(spn==3615) bytes.size else end)
            if(part.any { it !in 0..255 }) return "Неверные байты"
            return decode(part)
        }
    }
    private val lamps=listOf("MIL","Красная STOP","Жёлтая","Защита")
    private val statusSpn=listOf(1213,623,624,987)
    private val dm=listOf(65226,65227,65231)
    private fun pair(b:Int,index:Int)=(b shr (6-index*2)) and 3
    fun lampSummary(pgn:Int,bytes:List<Int>):String? {
        if(pgn !in dm || bytes.size<2 || bytes.take(2).any { it !in 0..255 }) return null
        return "Лампы · коды состояния/мигания · "+lamps.indices.joinToString(" · ") {
            lamps[it]+" "+pair(bytes[0],it)+"/"+pair(bytes[1],it)
        }
    }
    private fun ascii(b:List<Int>)=if(b.all { it in 32..126 } && b.any { it!=32 })
        b.map { it.toChar() }.joinToString("") else "Нет печатного текста"
    private fun number(b:List<Int>)=b[0]+256*b[1]
    private val stroke=listOf("Норма","Не работает","Превышение хода","Подтормаживание",
        "Резерв","Резерв","Ошибка датчика","Нет данных")
    private fun flags(b:Int,labels:List<String>)=labels.filterIndexed { i,_ -> b and (1 shl i)!=0 }
        .joinToString(", ").ifEmpty { "Нет установленных битов" }
    val fields:List<Field> = buildList {
        for(pg in dm) for(i in lamps.indices) {
            add(Field(pg,statusSpn[i],lamps[i]+" · код состояния",1,1){ pair(it[0],i).toString() })
            add(Field(pg,3038+i,lamps[i]+" · код мигания",2,1){ pair(it[0],i).toString() })
        }
        add(Field(39680,4180,"Код изготовителя словаря",1,2){ (8*it[0]+(it[1] and 7)).toString() })
        add(Field(43008,3615,"Текст дисплея",4,1){
            ascii(it.takeWhile { n->n!=0 && n!=255 })
        })
        for(pg in listOf(58112,65232)) add(Field(pg,1224,"Идентификатор теста",1,1){ it[0].toString() })
        add(Field(61445,162,"Запрошенный диапазон КПП",5,2,::ascii))
        add(Field(61445,163,"Текущий диапазон КПП",7,2,::ascii))
        for((pg,sp) in listOf(64779 to 5723,64781 to 5724,64783 to 5721,64785 to 5722))
            add(Field(pg,sp,"Наработка датчика NOx",6,2){
                if(it[1]>250) (if(it[1]==255) "Нет данных" else "Служебное значение") else number(it).toString()+" ч"
            })
        for((ix,axle) in listOf("Тягач · ось 2","Прицеп · ось 1","Прицеп · ось 5").withIndex()) {
            add(Field(64881,3787+8*ix,"$axle · ход тормоза слева",1+3*ix,2){
                stroke[((it[0] and 192) shr 5)+(it[1] and 1)]
            })
        }
        for((ix,axle) in listOf("Тягач · ось 3","Прицеп · ось 2").withIndex()) {
            add(Field(64881,3790+8*ix,"$axle · ход тормоза справа",2+3*ix,2){
                stroke[((it[0] and 128) shr 5)+(it[1] and 3)]
            })
        }
        add(Field(64906,3620,"Код J2012 · текст",2,5,::ascii))
        add(Field(64957,3085,"Числовой ID машины",3,2){ if(number(it)==65535) "Нет данных" else number(it).toString() })
        add(Field(64977,2806,"Версия ПО FMS",2,4,::ascii))
        add(Field(65137,1583,"Лазерный указатель · флаги",7,1){
            flags(it[0],listOf("Питание","Готовность","Цель","Предыдущий проход","Струна","Бордюр","Бит 7","Бит 8"))
        })
        add(Field(65230,1220,"Соответствие OBD · код",3,1){ it[0].toString() })
        add(Field(65251,3344,"Интервалы TSC1 · флаги",35,1){
            flags(it[0],listOf("10 мс","1000 мс","750 мс","500 мс","250 мс","100 мс","50 мс","Бит 8"))
        })
        for(group in 0..3) add(Field(65251,3345+group,"Назначение TSC1 · группа "+(group+1),36+group,1){
            flags(it[0],List(8){ i->if(group==3 && i==7) "Бит 8" else "P"+(group*8+i+1) })
        })
    }

    fun search(query:String,pgn:Int?):List<Field> {
        val parts=query.trim().split(Regex("\\s+")).filter { it.isNotBlank() }
        return fields.filter { f -> (pgn==null || f.pgn==pgn) && parts.all {
            when {
                it.startsWith("pgn=",true) -> it.drop(4).toIntOrNull()==f.pgn
                it.startsWith("spn=",true) -> it.drop(4).toIntOrNull()==f.spn
                it.all(Char::isDigit) -> it==f.spn.toString() || it==f.pgn.toString()
                else -> f.name.contains(it,true)
            }
        } }
    }
}
