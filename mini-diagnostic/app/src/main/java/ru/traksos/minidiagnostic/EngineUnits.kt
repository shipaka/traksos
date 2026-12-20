package ru.traksos.minidiagnostic

// Mini-1384-v2.csv and Scania CAN interface 03:05 issue 11 pp.45–47,53–55,67,88.
// Input is one assembled payload, not a CAN frame or a KWP response.
internal object EngineUnits {
    fun decode(pgn:Int,b:List<Int>):List<String>{
        require(b.size==8 && b.all{it in 0..255})
        val rows=mutableListOf<String>()
        fun field(spn:Int,title:String,index:Int,unit:String,scale:Double,bias:Double=0.0,wide:Boolean=false){
            val msb=b[index+if(wide)1 else 0]
            val raw=b[index]+if(wide)256*msb else 0
            val v=when(msb){
                255->"нет данных"
                254->"ошибка сигнала"
                in 251..253->"служебный код"
                else->java.math.BigDecimal.valueOf(scale).multiply(java.math.BigDecimal.valueOf(raw.toLong()))
                    .add(java.math.BigDecimal.valueOf(bias)).stripTrailingZeros().toPlainString().replace('.',',')+" "+unit
            }
            rows.add("SPN $spn · $title · $v")
        }
        when(pgn){
            61444->{
                field(190,"Обороты двигателя",3,"об/мин",0.125,wide=true)
                field(513,"Фактический момент",2,"%",1.0,-125.0)
                field(512,"Запрос водителя",1,"%",1.0,-125.0)
            }
            65262->{
                field(110,"Температура ОЖ",0,"°C",1.0,-40.0)
                field(175,"Температура масла",2,"°C",0.03125,-273.0,true)
                field(174,"Температура топлива",1,"°C",1.0,-40.0)
            }
            65263->{
                field(100,"Давление масла",3,"бар",0.04)
                field(98,"Уровень масла",2,"%",0.4)
                field(111,"Уровень ОЖ",7,"%",0.4)
                field(109,"Давление ОЖ",6,"бар",0.02)
                field(94,"Давление подачи топлива",0,"бар",0.04)
            }
            65270->{
                field(102,"Избыточное давление наддува",1,"бар",0.02)
                field(105,"Температура во впускном коллекторе",2,"°C",1.0,-40.0)
                field(173,"Температура выхлопа",5,"°C",0.03125,-273.0,true)
            }
            65271->{
                field(158,"Напряжение после замка",6,"В",0.05,wide=true)
                field(168,"Напряжение АКБ",4,"В",0.05,wide=true)
                field(167,"Напряжение системы зарядки",2,"В",0.05,wide=true)
            }
            else->error("Unsupported PGN")
        }
        return rows
    }

    fun dln7(b:List<Int>):String {
        val lines=mutableListOf<String>()
        fun show(label:String,code:Int,vararg states:String){
            val state=states.getOrNull(code)?:return
            if(state.isNotEmpty()) lines.add("$label · $state")
        }
        show("Индикатор SCR",b[1] and 7,"выключен","неисправность","нет реагента","мигает, неисправность","мигает, нет реагента")
        show("Некорректная остановка двигателя",(b[1] ushr 3) and 3,"нет","да")
        show("Замер уровня масла",b[1] ushr 5,"готов","ожидание","","","условия не выполнены","ошибка датчика")
        val n=b[2] and 15
        if(n!=15)lines.add("Таймер замера масла · "+when(n){
            0->"меньше 1 мин"
            13->"больше 12 мин"
            14->"ошибка"
            else->"$n мин"
        })
        show("Засорение воздушного фильтра",b[2] ushr 6,"нет","да")
        show("Ограничение момента",b[6] and 7,"нет","экология","ожидается по экологии","перегрев КПП","перегрев выхлопа","активно")
        return lines.joinToString("\n")
    }
}