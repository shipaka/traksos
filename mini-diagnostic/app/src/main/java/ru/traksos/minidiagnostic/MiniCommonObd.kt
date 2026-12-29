package ru.traksos.minidiagnostic

/** Only complete five-character OBD codes. Never infer these from a raw UDS number. */
internal object MiniCommonObd {
    val mercedes by lazy {
        mapOf("U1140" to "Нет связи. Конкретный узел по этой записи не определён.",
            "P14AB" to "Превышен второй порог выбросов",
            "P14AC" to "Превышен второй порог выбросов, причина не установлена",
            "P14AD" to "Качество раствора мочевины",
            "P14AE" to "Недостаточная дозировка реагента",
            "P2201" to "Недостоверное значение при контроле NOx",
            "P2202" to "Значение ниже диапазона измерения при контроле NOx"
        ).map{(code,label)->TruckReferenceExportRow("bulletin:MERCEDES_NOX_LF4","literal",code,label,
            "https://www.hella-gutmann.com/fileadmin/user_upload/Download-Dateien/Manuals/DE/manuals_quickstarts/mega_compaa_Nachtrag_LF4.pdf#page=9",
            "Только Mercedes-Benz · 457.9, 541.9, 542.9, 900.9, 902.9, 924.9, 926.9 · Hella Gutmann LF4. Сверьте двигатель.")}
    }
    val rows by lazy {
        val out=mutableListOf<TruckReferenceExportRow>()
        fun add(code:String,label:String){
            val url=when(code){
                in "U0001".."U0499"->"https://www.obd-codes.com/trouble_codes/obd-ii-u-network-codes.php"
                "P0650"->"https://law.resource.org/pub/us/cfr/ibr/005/sae.j2012.2002.pdf#page=21"
                else->"https://www.obd-codes.com/"+code.take(3).lowercase()+"-codes"
            }
            out.add(TruckReferenceExportRow("standard:OBD","literal",code,label,url,
                "Общее обозначение OBD. Сверьте исполнение двигателя и обозначение цепи. Код не подтверждает поломку детали."))
        }
        fun power(n:Int)="P"+n.toString().padStart(4,'0')
        val states=listOf("неисправность цепи","значение вне рабочего диапазона или неверная характеристика","низкий сигнал","высокий сигнал","прерывистый сигнал")
        fun series(start:Int,name:String){
            states.forEachIndexed{i,state->add(power(start+i),"$name · $state")}
        }
        series(100,"Измерение расхода воздуха A")
        series(105,"Абсолютное давление во впуске или атмосферное давление")
        series(110,"Температура воздуха на впуске, ряд 1")
        series(115,"Датчик температуры охлаждающей жидкости 1")
        series(120,"Датчик положения дросселя A")
        series(180,"Датчик температуры топлива A")
        series(185,"Датчик температуры топлива B")
        series(190,"Датчик давления в топливной рампе A")
        series(195,"Температура моторного масла")
        series(220,"Датчик положения дросселя или педали B")
        series(225,"Датчик положения дросселя или педали C")
        series(251,"Дозирование топлива в ТНВД, канал A")
        series(256,"Дозирование топлива в ТНВД, канал B")
        series(335,"Датчик положения коленвала A")
        series(340,"Датчик положения распредвала A, ряд 1")
        series(345,"Датчик положения распредвала A, ряд 2")
        add("P0200","Неисправность цепи управления форсунками")
        add("P0300","Случайные пропуски воспламенения или пропуски в нескольких цилиндрах")
        for(i in 1..12){
            add(power(200+i),"Цилиндр $i · неисправность цепи форсунки")
            add(power(300+i),"Цилиндр $i · пропуски воспламенения")
            add(power(261+(i-1)*3),"Цилиндр $i · низкий сигнал цепи форсунки")
            add(power(262+(i-1)*3),"Цилиндр $i · высокий сигнал цепи форсунки")
            add(power(263+(i-1)*3),"Цилиндр $i · отклонение вклада цилиндра в работу двигателя")
        }
        add("P0219","Обороты двигателя превысили допустимое значение")
        add("P0380","Цепь свечей накаливания или подогревателя A")
        add("P0381","Цепь контрольной лампы предпускового подогрева")
        add("P0382","Цепь свечей накаливания или подогревателя B")
        listOf("нарушение потока","недостаточный поток","избыточный поток","сбой цепи управления",
            "отклонение регулирования","низкий сигнал датчика A","высокий сигнал датчика A",
            "низкий сигнал датчика B","высокий сигнал датчика B","неисправность цепи датчика A"
        ).forEachIndexed{i,label->add(power(400+i),"Рециркуляция отработавших газов (EGR) · $label")}
        for((prefix,name) in mapOf("P203" to "Уровень реагента","P204" to "Давление реагента","P205" to "Температура бака реагента")){
            states.forEachIndexed{i,label->add(prefix+"ABCDE"[i],"$name · $label")}
        }
        add("P203F","Слишком низкий уровень реагента")
        add("P2062","Обрыв цепи управления подачей реагента или регенерацией")
        add("P2063","Низкий сигнал цепи управления подачей реагента или регенерацией")
        add("P2064","Высокий сигнал цепи управления подачей реагента или регенерацией")
        add("P0650","Неисправность цепи управления лампой Check Engine")
        add("U0001","Нарушение связи по высокоскоростной шине CAN")
        MiniObdExpansion.append(::add)
        MiniObdPowerNetwork.append(::add)
        MiniObdElectrics.append(::add)
        out.toList()
    }
}
