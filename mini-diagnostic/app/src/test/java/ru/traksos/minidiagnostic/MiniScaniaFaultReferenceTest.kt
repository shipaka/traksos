package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class MiniScaniaFaultReferenceTest {
    private fun identity(size:Int,vararg fields:Pair<Int,String>):String{
        val b=ByteArray(size){32}
        fields.forEach{(offset,value)->value.toByteArray(Charsets.US_ASCII).copyInto(b,offset)}
        return "*90 128 "+b.joinToString(" "){(it.toInt() and 255).toString()}
    }
    private val raw="Код 23\nЗапись HEX 00 17 00 00 00 00 00 00 00 00"
    @Test fun exactPartFingerprintAndFamilyScopeAreMandatory(){
        val response=identity(130,0 to "1943668",24 to "Hella",91 to "CUV 1.00")
        assertEquals(MiniScaniaFaultReference.cuv,MiniScaniaFaultReference.scope("1E","Видимость · Hella CUV 1.00",response))
        assertNull(MiniScaniaFaultReference.scope("19","Видимость · Hella CUV 1.00",response))
        assertNull(MiniScaniaFaultReference.scope("1E","Видимость",response))
        val wrong=identity(130,0 to "1943669",24 to "Hella",91 to "CUV 1.00")
        assertNull(MiniScaniaFaultReference.scope("1E","Видимость · Hella CUV 1.00",wrong))
        val shown=miniOemCodeDisplay(raw,MiniScaniaFaultReference.cuv)
        assertTrue(shown.contains("1943668"));assertTrue(shown.contains("стояночных огней"))
        assertTrue(shown.contains("Активность ошибки не установлена"));assertTrue(shown.endsWith(raw.lines().last()))
        assertTrue(miniOemCodeDisplay(raw).contains("Расшифровка отсутствует"))
        assertTrue(miniOemCodeDisplay("Код 101",MiniScaniaFaultReference.cuv).contains("переключателя освещения S1"))
        assertTrue(miniOemCodeDisplay("Код 122",MiniScaniaFaultReference.cuv).contains("дальним светом"))
        assertTrue(miniOemCodeDisplay("Код 999",MiniScaniaFaultReference.cuv).contains("Расшифровка отсутствует"))
        assertTrue(miniOemCodeDisplay("Код 65495",MiniScaniaFaultReference.cuv).contains("статус зарядки"))
        assertTrue(miniOemCodeDisplay("Код 3",MiniScaniaFaultReference.cuv).contains("ближний свет справа"))
    }
    @Test fun ems8704IsExplicitlyAmbiguousAndNeverCrossesAnotherEcu(){
        val response=identity(360,121 to "EMS S6",129 to "DC1224 ",179 to "HPI ")
        assertEquals(MiniScaniaFaultReference.ems,MiniScaniaFaultReference.scope("00","Двигатель EMS S6 · DC1224 HPI",response))
        assertNull(MiniScaniaFaultReference.scope("0B","Двигатель EMS S6",response))
        val code="Код 8704\nЗапись HEX 22 00 00 00 00 00 00 00 00 00"
        val shown=miniOemCodeDisplay(code,MiniScaniaFaultReference.ems)
        assertTrue(MiniScaniaFaultReference.ambiguous(MiniScaniaFaultReference.ems,code))
        assertTrue(shown.contains("Неоднозначная расшифровка"))
        assertTrue(shown.contains("датчика NOx после катализатора"))
        assertTrue(shown.contains("Датчик давления наддува"))
        assertTrue(shown.contains("2098557"))
        assertTrue(shown.contains("2110164"))
        assertTrue(shown.contains("Активность ошибки не установлена"))
        assertTrue(shown.endsWith(code.lines().last()))
        assertFalse(MiniScaniaFaultReference.ambiguous(MiniScaniaFaultReference.cuv,code))
        assertFalse(MiniScaniaFaultReference.ambiguous(MiniScaniaFaultReference.ems,"Код 8705"))
        assertTrue(miniOemCodeDisplay(code,MiniScaniaFaultReference.cuv).contains("Расшифровка отсутствует"))
        assertTrue(miniOemCodeDisplay("Код 5657",MiniScaniaFaultReference.ems).contains("Справочно: версия ЭБУ не подтверждена"))
    }
    @Test fun conditionalFieldBatchIsExactFamilyScopedAndNeverAssumesActivity(){
        val bms=identity(193,34 to "Knorr-Bremse",169 to "BMS EBS5")
        val icl=identity(263,66 to "ICL ICL2 C")
        val coo=identity(154,52 to "Scania CV AB",119 to "COO7x")
        assertEquals(MiniScaniaFaultReference.bms,MiniScaniaFaultReference.scope("0B","Тормоза EBS · Knorr-Bremse BMS EBS5",bms))
        assertEquals(MiniScaniaFaultReference.icl,MiniScaniaFaultReference.scope("17","Приборы · ICL2 C",icl))
        assertEquals(MiniScaniaFaultReference.coo,MiniScaniaFaultReference.scope("27","Координатор COO",coo))
        assertNull(MiniScaniaFaultReference.scope("27","Координатор COO",identity(154,52 to "Scania CV AB",119 to "COO8x")))
        assertEquals(26,MiniScaniaFieldCandidates.entries.size)
        MiniScaniaFieldCandidates.entries.forEach{row->
            val shown=miniOemCodeDisplay("Код "+row.number,row.scope)
            assertTrue(row.number,shown.contains("Справочно: версия ЭБУ не подтверждена"))
            assertTrue(row.number,shown.contains(row.source))
            assertTrue(row.number,shown.contains("Активность ошибки не установлена"))
            assertTrue(row.number,miniOemCodeDisplay("Код "+row.number,MiniScaniaFaultReference.cuv).contains("Расшифровка отсутствует"))
        }
        assertNull(MiniScaniaFieldCandidates.find(MiniScaniaFaultReference.bms,"5657"))
        assertNull(MiniScaniaFieldCandidates.find(MiniScaniaFaultReference.ems,"21524"))
    }
    @Test fun ecasPartScopeDoesNotCrossOverToOtherBlocks(){
        val response=identity(224,0 to "1851677",18 to "WABCO",121 to "ECAS CAN2")
        assertEquals(MiniScaniaFaultReference.ecas,MiniScaniaFaultReference.scope("2F","Задняя подвеска · WABCO ECAS CAN2",response))
        assertNull(MiniScaniaFaultReference.scope("1E","Задняя подвеска · WABCO ECAS CAN2",response))
        assertNull(MiniScaniaFaultReference.scope("2F","Задняя подвеска · WABCO ECAS CAN2",identity(224,0 to "1851678",18 to "WABCO",121 to "ECAS CAN2")))
        val shown=miniOemCodeDisplay("Код 306",MiniScaniaFaultReference.ecas)
        assertTrue(shown.contains("1851677"));assertTrue(shown.contains("слева ведущего моста"))
        assertTrue(miniOemCodeDisplay("Код 306",MiniScaniaFaultReference.cuv).contains("Расшифровка отсутствует"))
    }
    @Test fun allSixAccCodesAreConditionalNotExact(){
        val response=identity(117,92 to " ACC ")
        assertEquals(MiniScaniaFaultReference.acc,MiniScaniaFaultReference.scope("19","Климат ACC",response))
        assertNull(MiniScaniaFaultReference.scope("19","Климат ACC",identity(117,92 to " ACCX")))
        assertNull(MiniScaniaFaultReference.scope("1E","Климат ACC",response))
        for(code in listOf(5,2,4,20,22,6)){
            val shown=miniOemCodeDisplay("Код $code",MiniScaniaFaultReference.acc)
            assertTrue(shown.contains("Справочно: версия ЭБУ не подтверждена"))
            assertTrue(shown.contains("Активность ошибки не установлена"))
        }
        assertFalse(miniOemCodeDisplay("Код 23",MiniScaniaFaultReference.acc).contains("стояночных огней"))
    }
    @Test fun documentedG2011FieldCodesKeepExactScopeAndUnknownActivity(){
        // Construct only the documented fixed, non-personal markers. This is
        // a synthetic display regression, not another physical read.
        data class Fixture(val address:String,val title:String,val reply:String,val expected:String,val codes:List<Int>)
        val fixtures=listOf(
            Fixture("00","Двигатель EMS S6 · DC13103 PDE",identity(376,121 to "EMS S6",129 to "DC13103",179 to "PDE",360 to "DC13103"),MiniScaniaFaultReference.ems,listOf(5657,5635,4106,4108,4114,4124,8704,4144,8263)),
            Fixture("0B","Тормоза EBS · Knorr-Bremse BMS EBS5",identity(193,34 to "Knorr-Bremse",169 to "BMS EBS5"),MiniScaniaFaultReference.bms,listOf(21524,31431,31253,30919,30741,14358,31252,21525,2790,3087,3088,65513,2788)),
            Fixture("17","Приборы · ICL2 C",identity(263,66 to "ICL ICL2 C"),MiniScaniaFaultReference.icl,listOf(1794,4208)),
            Fixture("2F","Задняя подвеска · WABCO ECAS CAN2",identity(224,0 to "1851677",18 to "WABCO",121 to "ECAS CAN2"),MiniScaniaFaultReference.ecas,listOf(306)),
            Fixture("1E","Видимость · Hella CUV 1.00",identity(130,0 to "1943668",24 to "Hella",91 to "CUV 1.00"),MiniScaniaFaultReference.cuv,listOf(23,101,122,65495,3)),
            Fixture("27","Координатор COO · COO7x",identity(154,52 to "Scania CV AB",119 to "COO7x"),MiniScaniaFaultReference.coo,listOf(689,65424,801)),
            Fixture("19","Климат ACC",identity(117,92 to " ACC "),MiniScaniaFaultReference.acc,listOf(5,2,4,20,22,6))
        )
        var matched=0;var conditional=0;var ambiguous=0
        for(f in fixtures){
            val scope=MiniScaniaFaultReference.scope(f.address,f.title,f.reply)
            assertEquals(f.expected,scope)
            for(code in f.codes){
                val shown=miniOemCodeDisplay("Код $code",scope)
                assertTrue(shown.contains("Активность ошибки не установлена"))
                assertFalse(shown.contains("Расшифровка отсутствует"))
                when{
                    shown.contains(MiniScaniaFaultReference.ambiguityTitle)->ambiguous++
                    shown.contains("Вторичный справочник для номера ЭБУ")->matched++
                    shown.contains("Справочно: версия ЭБУ не подтверждена")->conditional++
                    else->fail(shown)
                }
            }
        }
        assertEquals(6,matched);assertEquals(32,conditional);assertEquals(1,ambiguous)
        val ems=fixtures.first()
        assertNull(MiniScaniaFaultReference.scope("00",ems.title,identity(376,121 to "EMS S6",129 to "DC13103",179 to "PDE",360 to "DC13104")))
        assertNull(MiniScaniaFaultReference.scope("00","Двигатель EMS S6 · неподтверждённый",ems.reply))
    }
    @Test fun actualReaderReceivesCodesWithoutChangingRawAndAddsScope(){
        val response=identity(130,0 to "1943668",24 to "Hella",91 to "CUV 1.00")
        val wire=mutableListOf<String>()
        val r=MiniScaniaRead.read("1E",{cmd->
            wire.add(cmd)
            when(cmd){
                "*608_1A_80"->response
                "*608_17_FF_FF"->"*87 1 0 23 0 0 0 0 0 0 0 0"
                "*607"->"*1"
                "*203"->if(wire.any{it.startsWith("*66A")})"*1 0000" else "*0 0000"
                else->if(cmd.startsWith("*66A"))"*256" else when(cmd){
                    "*20A"->"*CDP+"
                    "*200"->"*123456"
                    "*201"->"*3201"
                    "*60b"->"*128"
                    "*60bc"->"*121"
                    else->error(cmd)
                }
            }
        },{}){_,_->}
        val row=r.blocks.single()
        assertTrue(row.complete)
        assertEquals(MiniScaniaFaultReference.cuv,row.oemReference)
        assertEquals(listOf(raw),row.codes)
    }
}
