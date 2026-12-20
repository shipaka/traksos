package ru.traksos.minidiagnostic

import java.math.BigDecimal

/** Offline only. Input is a complete, consistently aligned response payload. */
internal class HdMeasuredScale private constructor(val protocol:String,val report:String) {
    companion object {
        private val rows by lazy {
            """9hdmb_ata_all|1|18DAF11D|6*_1_500_*|049 / 1783756|Шаблон с двумя звёздочками
8hdmb_ssam_sca_1|1|18DAF121|6*_1_500_*|049 / 1783778||2|2
8hdmb_cgw_1|1|18DAF125|6*_1_500_*|049 / 1783761||4|4
9hdmb_cgw_all|1|18DAF125|6*_1_500_*|049 / 1783795||4|4
9hdmb_icm_0003|1|18DAF12E|6*_1_500_*|049 / 1783803|Шаблон с двумя звёздочками
9hdmb_wspc_000001|1|18DAF14C|6*_1_500_*|049 / 1783817|Шаблон с двумя звёздочками
9hdmb_mdd_000003|1|18DAF17C|6*_1_500_*|049 / 1783815|Шаблон с двумя звёздочками
9hdmb_mdp_000003|1|18DAF17D|6*_1_500_*|049 / 1783816|Шаблон с двумя звёздочками
9hdmb_srrr_000008|1|18DAF185|6*_1_500_*|049 / 1783818 | 062 / 1783819 | 120 / 1783820|
8hdmb_mux1_2_3_2|1|18DAF18C|6*_1_500_*|049 / 1783810||3|3
9hdmb_unimog_mux3_000001|1|18DAF18C|6*_1_500_*|049 / 1783802||3|3
8hdmb_tcc_1|1|18DAF197|6*_1_500_*|049 / 1783780||2|2
9hdmb_tcc_all|1|18DAF197|6*_1_500_*|049 / 1783798||2|2
9hdmb_unimog_stcu_0001|1|18DAF1D0|6*_1_500_*|049 / 1783799|Шаблон с двумя звёздочками
8hdmb_cds_1|1|18DAF1E5|6*_1_500_*|049 / 1783762||1|1
9hdmb_cds_all|1|18DAF1E5|6*_1_500_*|049 / 1783796||1|1
9hdmb_dcmd_000005|1|18DAF1EC|6*_1_500_*|049 / 1783770||2|2
9hdmb_dcmp_000005|1|18DAF1ED|6*_1_500_*|049 / 1783771||1|1
8hdmb_com_1|1|18DAF1FC|6*_1_500_*|049 / 1783767 | 062 / 1783768 | 120 / 1783769||2|2
9hdmb_com_all|1|18DAF1FC|6*_1_500_*|049 / 1783797||2|2
8hdmb_mux1_2_3_1|1|21|6*_1_500_*|049 / 1783808||1|1
9hdmb_unimog_mux1_000401|1|21|6*_1_500_*|049 / 1783800||1|1
8hdmb_mux1_2_3_1|1|47|6*_1_500_*|049 / 1783809||1|1
9hdmb_unimog_mux2_200|1|47|6*_1_500_*|049 / 1783801||1|1
9hdvolvo_wrg_1|1|18DAF226|68_1_500_*|050 / 1784087|
9hdvolvo_vs_1|1|18DAF263|68_1_500_*|050 / 1784088|
9hdvolvo_audio_1|1|18DAF280|68_1_500_*|050 / 1784074|
9hdvolvo_sem_1|1|18DAF282|68_1_500_*|050 / 1784116|Шаблон без явного адреса
9hdvolvo_ddm_1|1|18DAF2A0|68_1_500_*|050 / 1784079|
9hdvolvo_pdm_1|1|18DAF2A1|68_1_500_*|050 / 1784082|
9hdvolvo_lecm_1|1|18DAF2A2|68_1_500_*|050 / 1784081|
9hdvolvo_alarm_1|1|18DAF2C0|68_1_500_*|050 / 1784073|
9hdvolvomid214_fe_fl|1|D6|*|050 / 1783857 | 111 / 1783858||1|1
9hdvolvomid214_pid|1|D6|*|050 / 1783949 | 111 / 1783950||1|1
9hdvolvomid231_pid|1|E7|*|050 / 1783953 | 111 / 1783954|
9hdrenault_wrg_1|1|18DAF226|68_1_500_*|051 / 1784314|
9hdrenault_vs_1|1|18DAF263|68_1_500_*|051 / 1784315|
9hdrenault_audio_1|1|18DAF280|68_1_500_*|051 / 1784301|
9hdrenault_ddm_1|1|18DAF2A0|68_1_500_*|051 / 1784306|
9hdrenault_pdm_1|1|18DAF2A1|68_1_500_*|051 / 1784309|
9hdrenault_lecm_1|1|18DAF2A2|68_1_500_*|051 / 1784308|
9hdrenault_alarm_1|1|18DAF2C0|68_1_500_*|051 / 1784300|
9hdrenaultmid214|1|D6|*|051 / 1784175|
9hdrenaultmid214|2|D6|*|051 / 1784176|
9hdrenaultmid231|1|E7|*|051 / 1784250|
9hdrenaultmid231|2|E7|*|051 / 1784251|
9hdmanhydrodrive_1|1|1B|4B_03_80_1B_F0_01_3E|052 / 1784335|Четвёртое поле 1B совпало с ID
9hdmanzbr2_tgx_1|1|21|4B_03_81_21_F0_3E|052 / 1784341|Четвёртое поле 21 совпало с ID
9hdmantuer_trw_tgx_1|1|A8|4B_03_81_A8_F0_3E|052 / 1784337|Четвёртое поле A8 совпало с ID
8hdman_obdu_1|1|FB|4B_03_81_FB_F0_3E|052 / 1784339|Четвёртое поле FB совпало с ID
9hdsca_alm1_1|1|18DAFA1D|6A_1_500_*|053 / 1784432|Шаблон без явного адреса · другой Init при том же ID и Sim|2|0
9hdscalas2_1|1|18DAFA1D|6A_1_250_*|053 / 1784401||2|1
9hdscalas_1|1|18DAFA1D|6A_1_250_*|053 / 1784378||2|1
9hdscaausm1_1|1|18DAFA2C|6A_1_250_*|053 / 1784382|Шаблон без явного адреса
9hdsca_inl2_1|1|18DAFADD|6A_1_500_18DADDFA_*|053 / 1784441|
9hdsca_dcs1_1|1|18DAFAEC|6A_1_500_*|053 / 1784443|Шаблон без явного адреса
9hdsca_pds1_1|1|18DAFAED|6A_1_500_*|053 / 1784444|Шаблон без явного адреса
9hdsca_cms_1|1|1CDAFA47|6A_1_500_*|053 / 1784440|Шаблон без явного адреса
9hdsca_aus4_1|1|1CDAFA4C|6A_1_500_*|053 / 1784437|Шаблон без явного адреса
9hdscasrc_1|1|1CDAFA7E|6A_1_500_*|053 / 1784449|Шаблон без явного адреса
9hdsca_inl2_1|2|1CDAFADD|6A_1_500_1CDADDFA_*|053 / 1784442|
9hdscaaus3_1|1|2C|6A_1_250_*|053 / 1784411|Шаблон без явного адреса
9hdvolvobus_mid164_cecm-c_chassi_1|1|A4|*|061 / 1784495|
9hdvolvobus_mid164_cecm-c_chassi_1|2|A4|*|061 / 1784496|
9hdvolvobus_mid164_cecm-c_chassi_1|3|A4|*|061 / 1784497|
9hdvolvobus_mid206_radio_1|1|CE|*|061 / 1784511||1|1
9hdvolvobus_mid206_radio_1|2|CE|*|061 / 1784512|
9hdvolvobus_mid206_radio_1|3|CE|*|061 / 1784513|
9hdvolvo_mid247_1|1|F7|*|061 / 1784658|MID 247 → F7
8hdmb_bus_mux1_1|1|18DAF121|6*_1_500_*|062 / 1784745 | 120 / 1784746||2|2
9hdmb_bus_mux1_000401|1|18DAF121|6*_1_500_*|062 / 1784691 | 120 / 1784692||2|2
8hdmb_bus_cgw_1|1|18DAF125|6*_1_500_*|062 / 1784729 | 120 / 1784730||4|4
9hdmb_bus_cgw_020109|1|18DAF125|6*_1_500_*|062 / 1784687 | 120 / 1784688||4|4
9hdmb_cgw_citaro_e_020508|1|18DAF125|6*_1_500_*|062 / 1784767 | 120 / 1784768||4|4
8hdmb_bus_mux2_1|1|18DAF147|6*_1_500_*|062 / 1784747 | 120 / 1784748||2|2
9hdmb_bus_mux2_000401|1|18DAF147|6*_1_500_*|062 / 1784693 | 120 / 1784694||2|2
9hdmb_bus_smux_000000|1|18DAF148|6*_1_500_*|062 / 1784689 | 120 / 1784690|
9hdmb_ccu_000002|1|18DAF14E|6*_1_500_*|062 / 1784799 | 120 / 1784800|
9hdmb_rkm_000002|1|18DAF18A|6*_1_500_*|062 / 1784757 | 120 / 1784758|
8hdmb_bus_mux3_1|1|18DAF18C|6*_1_500_*|062 / 1784749 | 120 / 1784750||3|3
9hdmb_bus_mux3_000001|1|18DAF18C|6*_1_500_*|062 / 1784695 | 120 / 1784696||3|3
8hdmb_bus_mux4_1|1|18DAF18D|6*_1_500_*|062 / 1784751 | 120 / 1784752||1|1
9hdmb_bus_mux4_000001|1|18DAF18D|6*_1_500_*|062 / 1784697 | 120 / 1784698||1|1
8hdmb_bus_mux5_1|1|18DAF18E|6*_1_500_*|062 / 1784753 | 120 / 1784754||1|1
9hdmb_bus_mux5_000001|1|18DAF18E|6*_1_500_*|062 / 1784699 | 120 / 1784700||1|1
9hdmb_mux6_000002|1|18DAF18F|6*_1_500_*|062 / 1784755 | 120 / 1784756|
9hdmb_ccc_000707|1|18DAF197|6*_1_500_*|062 / 1784705 | 120 / 1784706||2|2
9hdmb_dcl1_000002|1|18DAF1E1|6*_1_500_*|062 / 1784801 | 120 / 1784802|
9hdmb_edcu_000504|1|18DAF1EF|6*_1_500_*|062 / 1784809 | 120 / 1784810|
9hdmb_api2_000201|1|18DAF1F6|6*_1_500_*|062 / 1784771 | 120 / 1784772|
9hdmb_api1_000201|1|18DAF1F7|6*_1_500_*|062 / 1784769 | 120 / 1784770|
9hdmb_com_000004|1|18DAF1FC|6*_1_500_*|062 / 1784723 | 120 / 1784724||2|2
9hdscabcs_1|1|18DAFA21|6A_1_250_*|069 / 1784811|Шаблон без явного адреса
9hdsca_mgu_1|1|18DAFAF0|6A_1_250_*|069 / 1784823|Шаблон без явного адреса""".lines().map { it.split('|') }.groupBy { it.first() }
        }
        private fun collision(row:List<String>)=if(row.size<8) "" else
            "\nДругих профилей с теми же Sim и ID — ${row[6]}, из них с тем же Init — ${row[7]}. Сверьте протокол."
        fun source(name:String)=rows[name].orEmpty().joinToString("") {
            "\nSim ${it[1]} · ${it[2]} · Init ${it[3]} ${it[5]}${collision(it)}\nЗамеры: fit=$name:${it[1]}:${it[2]}:spnНомер:ед:1:u8:HEX/значение:HEX/значение:HEX/значение\nСправка: slot=$name:${it[1]}:${it[2]}:SPNномер[:байт:сдвиг:HEX]"
        }

        fun lookup(input:String):HdMeasuredScale? {
            if(input.length>400) return null
            val p=input.split(':')
            if(p.size!=4 && p.size!=7) return null
            val v=HdAutocomReference.exact(p[0],p[1],p[2])?.takeIf { it.pending } ?: return null
            val row=rows[v.protocol]?.singleOrNull { it[1]==v.sim && it[2]==v.id } ?: return null
            val scope=HdScanScope.exact(v.protocol,v.sim,v.id) ?: return null
            val id=p[3].lowercase().removePrefix("spn").toIntOrNull() ?: return null
            val description=HdAutocomSlots.describe(id).ifEmpty { return null }
            val result=if(p.size==7) {
                val pos=p[4].toIntOrNull() ?: return null
                val shift=p[5].toIntOrNull() ?: return null
                val raw=HdAutocomFormats.bySpn[id]?.code(p[6],pos,shift) ?: return null
                "\nБайт $pos · сдвиг $shift · исходный код $raw. Значение состояния требует таблицы SPN."
            } else ""
            return HdMeasuredScale(v.protocol,"${v.protocol} · $scope${collision(row)}$description$result\nSPN выбран вручную. Поддержка блоком не подтверждена.")
        }

        fun parse(input:String):HdMeasuredScale? {
            if(input.length>5000) return null
            val p=input.split(':')
            if(p.size !in 10..23) return null
            val v=HdAutocomReference.exact(p[0],p[1],p[2])?.takeIf { it.pending } ?: return null
            val row=rows[v.protocol]?.singleOrNull { it[1]==v.sim && it[2]==v.id } ?: return null
            if(!p.slice(3..4).all { it.matches(Regex("[\\p{L}0-9_%°²./-]{1,32}")) }) return null
            val pos=p[5].toIntOrNull()?.takeIf { it in 1..128 } ?: return null
            val type=p[6]
            val id=p[3].lowercase().takeIf { it.startsWith("spn") }?.drop(3)?.toIntOrNull()
            if(id!=null && HdAutocomFormats.bySpn[id]?.bits?.let { it>0 }==true) return null
            val packed=id?.let { HdPackedSlots.bySpn[it] }?.takeIf { it.type==type }
            if(packed==null && type !in setOf("u8","s8","u16le","s16le","u16be","s16be","u24le","u32le","s32le","u32be","s32be")) return null
            val width=if(packed!=null) (packed.bits+7)/8 else type.drop(1).takeWhile { it.isDigit() }.toInt()/8
            val modulus=1L shl (8*width)
            val points=linkedMapOf<Long,BigDecimal>()
            var length=0
            for(sample in p.drop(7)) {
                val hex=sample.substringBefore('/')
                val y=sample.substringAfter('/',"").replace(',','.')
                if(!hex.matches(Regex("(?:[a-fA-F0-9]{2}){1,128}")) || hex.length<2*(pos+width-1)) return null
                if(length!=0 && length!=hex.length) return null
                length=hex.length
                if(!y.matches(Regex("-?[0-9]{1,12}(?:[.][0-9]{1,9})?"))) return null
                fun byte(i:Int)=hex.substring(i*2-2,i*2).toInt(16)
                var n=0L
                for(i in 0 until width) {
                    val index=if(type.endsWith("be")) i else width-1-i
                    n=n*256+byte(pos+index)
                }
                val raw=if(packed!=null) n and packed.mask else if(type.startsWith("s") && n>=modulus/2) n-modulus else n
                if(packed?.status(raw)!=null) return null
                val value=y.toBigDecimal()
                if(points[raw]?.compareTo(value)?.let { it!=0 }==true) return null
                points[raw]=value
            }
            if(points.size<3) return null
            val sorted=points.toSortedMap()
            val x=sorted.firstKey()
            val z=sorted.lastKey()
            val dx=(z-x).toBigDecimal()
            val dy=sorted.getValue(z)-sorted.getValue(x)
            val b=sorted.getValue(x)*dx-dy*x.toBigDecimal()
            if(dy.signum()==0 || points.any { (r,y)-> (dy*r.toBigDecimal()+b).compareTo(y*dx)!=0 }) return null
            fun fraction(n:BigDecimal):String {
                val d=dx.movePointRight(n.scale()).toBigIntegerExact()
                val g=d.gcd(n.unscaledValue())
                return (n.unscaledValue()/g).toString()+if(d==g) "" else "/"+(d/g)
            }
            val scope=HdScanScope.exact(v.protocol,v.sim,v.id) ?: return null
            val references=MiniJ1939Parameters.signals.filter { field ->
                val unit=HdSignalBindings.metadata[field.channel]?.third ?: return@filter false
                
                type in setOf("u8","u16le","u32le") && length==16 && field.length==width &&
                    field.offset==pos-1 && field.bitShift==0 && field.bitMask>=modulus-1L &&
                    !field.noxReady && z.toLong()<=field.maxRaw && unit.equals(p[4],true) &&
                    unit !in setOf("код","№","0/1","") &&
                    (BigDecimal.valueOf(field.scale)*dx).compareTo(dy)==0 &&
                    (BigDecimal.valueOf(field.bias)*dx).compareTo(b)==0
            }.joinToString("") { "\nPGN ${it.pgn} · SPN ${it.spn} · ${it.channel}" }
            val comparison=HdAutocomSlots.compare(p[3],p[4],type,dx,dy,b)
            val note=if(references.isEmpty()) "" else
                "\nСовпадают позиция, единица и линейная формула J1939. Источник сигнала и допустимость значений не подтверждены.$references"
            return HdMeasuredScale(v.protocol,
                "${v.protocol} · $scope · ${p[3]} (${p[4]}) · байт $pos $type\n"+
                "По замерам: y = (${fraction(dy)}) × raw + (${fraction(b)}), raw $x…$z · точек ${points.size}. Заводская формула не подтверждена.$comparison$note${collision(row)}")
        }
    }
}
