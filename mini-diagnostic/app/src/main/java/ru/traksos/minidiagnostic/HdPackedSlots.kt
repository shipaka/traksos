package ru.traksos.minidiagnostic

import java.math.BigDecimal

/** diagnosis.dll J1939ProcessorDefinitions slots with explicit bit selections and special values.
 * The input begins at the field's first byte. No PGN or ECU address is inferred. */
internal object HdPackedSlots {
    data class Field(val slot:Int,val bits:Int,val factor:String,val bias:Int,val unit:String,
                     val last:Int,val unavailable:Int) {
        val mask=(1L shl bits)-1
        val type="bits$bits"
        fun status(raw:Long)=when {
            raw<0 || raw>mask -> "вне поля"
            raw>=unavailable -> "нет данных"
            raw>last -> "ошибка"
            else -> null
        }
        fun describe()="SLOT $slot · $type · младшие $bits бит LE · raw × $factor + ($bias) $unit · raw 0…$last"
    }
    val bySpn=mapOf(
        1811 to Field(141,6,"1",-32,"об",61,63),
        3684 to Field(263,6,"1",-32,"Ranges",61,63),
        4154 to Field(268,4,"0.125",0,"%",7,8),
        4191 to Field(268,4,"0.125",0,"%",7,8)
    )+listOf(2660,2661,2662,2663,2664,2697,2698,2699,2700,2701,2734,2735,2736,2737,2738,4494,4498,4516,4520,4524,4531,4535,4553,4557,4561,4568,4572,4590,4594,4598,4605,4609,4627,4631,4635,4642,4646,4664,4668,4672,4679,4683,4701,4705,4709,4716,4720,4738,4742,4746).associateWith { Field(205,10,"0.1",0,"%",1020,1023) }

    fun compare(field:Field,unit:String,type:String,dx:BigDecimal,dy:BigDecimal,b:BigDecimal):String {
        val state=when {
            type!=field.type -> "Для сравнения выберите ${field.type}"
            !field.unit.equals(unit,true) -> "Отличается единица"
            (field.factor.toBigDecimal()*dx).compareTo(dy)!=0 || (field.bias.toBigDecimal()*dx).compareTo(b)!=0 -> "Шкала отличается"
            else -> "Шкала совпала. Поддержка SPN блоком не установлена"
        }
        return "\nАвтоком J1939 · "+field.describe()+"\n"+state
    }
}
