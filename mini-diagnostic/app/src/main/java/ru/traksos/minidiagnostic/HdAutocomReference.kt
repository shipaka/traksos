package ru.traksos.minidiagnostic

import java.util.Locale
import java.math.BigDecimal

/** Scan + serial_help. Service measurements never enter CAN signal decoding. */
internal object HdAutocomReference {
    data class Variant(val protocol:String,val sim:String,val id:String,val sections:String,val pairs:String,val article:String,val pending:Boolean)
    private val byName by lazy {
        """9hdmb_ata_all|1|18DAF11D|049||NONE|1
8hdmb_ssam_sca_1|1|18DAF121|049|Сигнатура-011|NONE|1
8hdmb_cgw_1|1|18DAF125|049||CGW|1
9hdmb_cgw_all|1|18DAF125|049|Сигнатура-012|CGW|1
9hdmb_icm_0003|1|18DAF12E|049||NONE|1
9hdmb_wspc_000001|1|18DAF14C|049||NONE|1
9hdmb_mdd_000003|1|18DAF17C|049||MIRROR|1
9hdmb_mdp_000003|1|18DAF17D|049||MIRROR|1
9hdmb_srrr_000008|1|18DAF185|049 | 062 | 120||NONE|1
8hdmb_mux1_2_3_2|1|18DAF18C|049|Сигнатура-019|NONE|1
9hdmb_unimog_mux3_000001|1|18DAF18C|049||NONE|1
8hdmb_tcc_1|1|18DAF197|049|Сигнатура-022|NONE|1
9hdmb_tcc_all|1|18DAF197|049||NONE|1
9hdmb_unimog_stcu_0001|1|18DAF1D0|049||NONE|1
8hdmb_cds_1|1|18DAF1E5|049|Сигнатура-024|NONE|1
9hdmb_cds_all|1|18DAF1E5|049|Сигнатура-024|NONE|1
9hdmb_dcmd_000005|1|18DAF1EC|049|Сигнатура-027|NONE|1
9hdmb_dcmp_000005|1|18DAF1ED|049|Сигнатура-028|NONE|1
8hdmb_com_1|1|18DAF1FC|049 | 062 | 120||NONE|1
9hdmb_com_all|1|18DAF1FC|049|Сигнатура-030|NONE|1
8hdmb_mux1_2_3_1|1|21|049|Имя-007 | Сигнатура-072|NONE|1
9hdmb_unimog_mux1_000401|1|21|049|Сигнатура-072|NONE|1
8hdmb_mux1_2_3_1|1|47|049|Имя-007 | Сигнатура-077|NONE|1
9hdmb_unimog_mux2_200|1|47|049|Сигнатура-077|NONE|1
8hdvolvo_rciom_1|1|18DAF222|050|Сигнатура-037|RCIOM|0
9hdvolvo_wrg_1|1|18DAF226|050|Сигнатура-040|NONE|1
9hdvolvo_vs_1|1|18DAF263|050|Сигнатура-052|NONE|1
9hdvolvo_audio_1|1|18DAF280|050|Сигнатура-053|NONE|1
9hdvolvo_sem_1|1|18DAF282|050||NONE|1
9hdvolvo_ddm_1|1|18DAF2A0|050|Сигнатура-055|NONE|1
9hdvolvo_pdm_1|1|18DAF2A1|050|Сигнатура-056|NONE|1
9hdvolvo_lecm_1|1|18DAF2A2|050|Сигнатура-057|NONE|1
9hdvolvo_alarm_1|1|18DAF2C0|050|Сигнатура-058|NONE|1
9hdvolvo_ecs2_4x2_full|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_4x2_rear_air_rigid|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_4x2_rear_air_tractor|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_6x2_full_pusher|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_6x2_full_tag_rigid|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_6x2_rear_air_pusher|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_6x2_rear_air_tag_rigid|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_6x4_full|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_6x4_rear_air|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_8x2_rear_air|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_8x4_rear_air|1|96|050 | 111||ECS|0
9hdvolvo_ecs2_8x4tri_rear_air|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_4x2_full|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_4x2_rear_air_rigid|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_4x2_rear_air_tractor|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_4x2_rear_air_tractor_ind|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_6x2_full_pusher|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_6x2_full_tag_rigid|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_6x2_rear_air_pusher|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_6x2_rear_air_tag_rigid|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_6x4_full|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_6x4_rear_air|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_8x4_rear_air|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_8x4_tridem_full|1|96|050||ECS|0
9hdvolvo_ecs3_8x4_tridem_rear_air|1|96|050 | 111||ECS|0
9hdvolvo_ecs3_8x4_tridem_rear_air_ind|1|96|050 | 111||ECS|0
9hdvolvomid214_fe_fl|1|D6|050 | 111||NONE|1
9hdvolvomid214_pid|1|D6|050 | 111||NONE|1
9hdvolvomid231_pid|1|E7|050 | 111||NONE|1
9hdrenault_wrg_1|1|18DAF226|051|Сигнатура-040|NONE|1
9hdrenault_vs_1|1|18DAF263|051|Сигнатура-052|NONE|1
9hdrenault_audio_1|1|18DAF280|051|Сигнатура-053|NONE|1
9hdrenault_ddm_1|1|18DAF2A0|051|Сигнатура-055|NONE|1
9hdrenault_pdm_1|1|18DAF2A1|051|Сигнатура-056|NONE|1
9hdrenault_lecm_1|1|18DAF2A2|051|Сигнатура-057|NONE|1
9hdrenault_alarm_1|1|18DAF2C0|051|Сигнатура-058|NONE|1
9hdrenaultmid214|1|D6|051|Имя-093|NONE|1
9hdrenaultmid214|2|D6|051|Имя-093|NONE|1
9hdrenaultmid231|1|E7|051|Имя-098|NONE|1
9hdrenaultmid231|2|E7|051|Имя-098|NONE|1
8hdman_ebs5|1|0B|052|Имя-002|EBS|0
9hdmanhydrodrive_1|1|1B|052||NONE|1
9hdmanzbr2_tgx_1|1|21|052||NONE|1
8hdman_ebs5|2|2AA|052|Имя-002|EBS|0
9hdmanehla_can_1|1|388|052||EHLA|0
8hdman_mms_1|1|4C|052||NONE|0
9hdmantuer_trw_tgx_1|1|A8|052||TRW|1
8hdman_obdu_1|1|FB|052||NONE|1
9hdsca_alm1_1|1|18DAFA1D|053||NONE|1
9hdscalas2_1|1|18DAFA1D|053|Сигнатура-064|NONE|1
9hdscalas_1|1|18DAFA1D|053|Сигнатура-064|NONE|1
9hdscaausm1_1|1|18DAFA2C|053||NONE|1
9hdsca_inl2_1|1|18DAFADD|053|Имя-101|NONE|1
9hdsca_dcs1_1|1|18DAFAEC|053||NONE|1
9hdsca_pds1_1|1|18DAFAED|053||NONE|1
9hdsca_cms_1|1|1CDAFA47|053||NONE|1
9hdsca_aus4_1|1|1CDAFA4C|053||NONE|1
9hdscasrc_1|1|1CDAFA7E|053||NONE|1
9hdsca_inl2_1|2|1CDAFADD|053|Имя-101|NONE|1
9hdscaaus3_1|1|2C|053||NONE|1
9hdvolvobus_mid150_ecsgen3_b12_4x2|1|96|061|Имя-133|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b12_5kanals_led|1|96|061|Имя-134|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b12_6kanals_led|1|96|061|Имя-135|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b12_6x2|1|96|061|Имя-136|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b7_4x2|1|96|061|Имя-137|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b7_5kanals_led|1|96|061|Имя-138|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b7_6kanals_led|1|96|061|Имя-139|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b8r_4x2_crossover|1|96|061|Имя-140|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9_4x2_utan_tryckgivare|1|96|061|Имя-141|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9_5kanals_led|1|96|061|Имя-142|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9_6kanals_led|1|96|061|Имя-143|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9_6x2_utan_tryckgivare|1|96|061|Имя-144|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9l_5kanals_led|1|96|061|Имя-145|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9r_4x2|1|96|061|Имя-146|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9r_6x2|1|96|061|Имя-147|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_dubbelled|1|96|061|Имя-148|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b12_4x2|2|96|061|Имя-133|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b12_5kanals_led|2|96|061|Имя-134|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b12_6kanals_led|2|96|061|Имя-135|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b12_6x2|2|96|061|Имя-136|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b7_4x2|2|96|061|Имя-137|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b7_5kanals_led|2|96|061|Имя-138|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b7_6kanals_led|2|96|061|Имя-139|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b8r_4x2_crossover|2|96|061|Имя-140|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9_4x2_utan_tryckgivare|2|96|061|Имя-141|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9_5kanals_led|2|96|061|Имя-142|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9_6kanals_led|2|96|061|Имя-143|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9_6x2_utan_tryckgivare|2|96|061|Имя-144|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9l_5kanals_led|2|96|061|Имя-145|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9r_4x2|2|96|061|Имя-146|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_b9r_6x2|2|96|061|Имя-147|ECSBUS|0
9hdvolvobus_mid150_ecsgen3_dubbelled|2|96|061|Имя-148|ECSBUS|0
9hdvolvobus_mid164_cecm-c_chassi_1|1|A4|061||NONE|1
9hdvolvobus_mid164_cecm-c_chassi_1|2|A4|061|Имя-149|NONE|1
9hdvolvobus_mid164_cecm-c_chassi_1|3|A4|061|Имя-149|NONE|1
9hdvolvobus_mid206_radio_1|1|CE|061|Имя-152|RADIO|1
9hdvolvobus_mid206_radio_1|2|CE|061|Имя-152|RADIO|1
9hdvolvobus_mid206_radio_1|3|CE|061||RADIO|1
9hdvolvo_mid247_1|1|F7|061||NONE|1
8hdmb_bus_mux1_1|1|18DAF121|062 | 120||NONE|1
9hdmb_bus_mux1_000401|1|18DAF121|062 | 120|Сигнатура-011|NONE|1
8hdmb_bus_cgw_1|1|18DAF125|062 | 120||CGW|1
9hdmb_bus_cgw_020109|1|18DAF125|062 | 120||CGW|1
9hdmb_cgw_citaro_e_020508|1|18DAF125|062 | 120|Сигнатура-012|CGW|1
8hdmb_bus_mux2_1|1|18DAF147|062 | 120|Сигнатура-018|NONE|1
9hdmb_bus_mux2_000401|1|18DAF147|062 | 120||NONE|1
9hdmb_bus_smux_000000|1|18DAF148|062 | 120||NONE|1
9hdmb_ccu_000002|1|18DAF14E|062 | 120||NONE|1
9hdmb_rkm_000002|1|18DAF18A|062 | 120||NONE|1
8hdmb_bus_mux3_1|1|18DAF18C|062 | 120|Сигнатура-019|NONE|1
9hdmb_bus_mux3_000001|1|18DAF18C|062 | 120||NONE|1
8hdmb_bus_mux4_1|1|18DAF18D|062 | 120|Сигнатура-020|NONE|1
9hdmb_bus_mux4_000001|1|18DAF18D|062 | 120|Сигнатура-020|NONE|1
8hdmb_bus_mux5_1|1|18DAF18E|062 | 120|Сигнатура-021|NONE|1
9hdmb_bus_mux5_000001|1|18DAF18E|062 | 120|Сигнатура-021|NONE|1
9hdmb_mux6_000002|1|18DAF18F|062 | 120||NONE|1
9hdmb_ccc_000707|1|18DAF197|062 | 120|Сигнатура-022|NONE|1
9hdmb_dcl1_000002|1|18DAF1E1|062 | 120||NONE|1
9hdmb_edcu_000504|1|18DAF1EF|062 | 120||NONE|1
9hdmb_api2_000201|1|18DAF1F6|062 | 120||NONE|1
9hdmb_api1_000201|1|18DAF1F7|062 | 120||NONE|1
9hdmb_com_000004|1|18DAF1FC|062 | 120|Сигнатура-030|NONE|1
9hdscabcs_1|1|18DAFA21|069||NONE|1
9hdsca_mgu_1|1|18DAFAF0|069||NONE|1
9hdvolvo_ecs3_4x2_full_ind|1|96|111||ECS|0
9hdvolvo_ecs3_4x2_rear_air_rigid_ind|1|96|111||ECS|0
9hdvolvo_ecs3_6x2_full_pusher_ind|1|96|111||ECS|0
9hdvolvo_ecs3_6x2_full_tag_rigid_ind|1|96|111||ECS|0
9hdvolvo_ecs3_6x2_full_tag_tractor|1|96|111||ECS|0
9hdvolvo_ecs3_6x2_full_tag_tractor_ind|1|96|111||ECS|0
9hdvolvo_ecs3_6x2_rear_air_pusher_ind|1|96|111||ECS|0
9hdvolvo_ecs3_6x2_rear_air_tag_rigid_ind|1|96|111||ECS|0
9hdvolvo_ecs3_6x2_rear_air_tag_tractor|1|96|111||ECS|0
9hdvolvo_ecs3_6x2_rear_air_tag_tractor_ind|1|96|111||ECS|0
9hdvolvo_ecs3_6x4_full_ind|1|96|111||ECS|0
9hdvolvo_ecs3_6x4_rear_air_ind|1|96|111||ECS|0
9hdvolvo_ecs3_8x2_rear_air|1|96|111||ECS|0
9hdvolvo_ecs3_8x2_rear_air_ind|1|96|111||ECS|0
9hdvolvo_ecs3_8x4_rear_air_ind|1|96|111||ECS|0""".lines().map {
            val x=it.split('|')
            Variant(x[0],x[1],x[2],x[3],x[4],x[5],x[6]=="1")
        }.groupBy { it.protocol }
    }
    fun exact(protocol:String,sim:String,id:String)=byName[protocol.lowercase(Locale.ROOT)]?.singleOrNull {
        it.sim==sim && it.id.equals(id,true)
    }
    fun pending(name:String,paired:Boolean)=byName[name]?.any{it.pending && it.pairs.isNotEmpty()==paired}==true
    fun documented(name:String)=byName[name]?.any{it.article!="NONE"}==true
    private val notes=mapOf(
        "ECS" to "Volvo · справка по датчикам уровня. Питание 4,5–5,5 В, сигнал 0,5–4,5 В, в режиме езды 2,0–3,0 В. Применимость проверяется по комплектации.",
        "ECSBUS" to "Volvo Bus ECS3 · питание датчика уровня 4,5–5,5 В, рабочий сигнал 0,5–4,5 В, в режиме езды 2,0–3,0 В.",
        "EHLA" to "MAN EHLA · статьи 3555 и 3556. Передний и задний мосты раздельно. При прямом положении отклонение от 0° до ±0,05°, опорное значение датчика 2,50 ± 0,15 В. Это условия калибровки.",
        "EBS" to "MAN EBS5 · статья 3990. При калибровке ESP отклонение переднего моста от прямого положения не более 0,05°. Это не угол руля.",
        "CGW" to "Mercedes CGW · статья 3986 описывает перенос параметров, коэффициенты текущих данных не приведены.",
        "MIRROR" to "MirrorCam · статья 6015 относится к геометрии калибровки камеры. Размеры шаблона нельзя использовать для пересчёта данных дисплея.",
        "RADIO" to "Volvo · в справке radio_test описано сопоставление кнопки с отображаемым состоянием. Кодировка MID 206 не указана.",
        "TRW" to "MAN · статьи 3596 и 3600. Поиск исходной детали по номеру, например part=81258067000. Сторону и совместимость сверяйте по машине.",
        "RCIOM" to "Volvo RCIOM · статья 4196. Давление в ресивере выше 8 бар указано как условие процедуры калибровки уровня."
    )
    fun describe(name:String):String {
        val rows=byName[name] ?: return ""
        return buildString {
            for(r in rows){
                append("\nScan · Sim ${r.sim} · ID ${r.id} · разделы ${r.sections}")
                if(r.pending) append(if(r.pairs.isEmpty()) " · без пары" else " · сравнение ${r.pairs}")
            }
            rows.mapNotNull{notes[it.article]}.distinct().forEach{append("\n$it")}
        }
    }

    // Article 5448 and 5447 express manual values in hundredths of a millimetre.
    // Reject precision loss. No inferred diagnostic scaling or ECU write.
    fun traxonHundredths(a:BigDecimal,b:BigDecimal=BigDecimal.ZERO):Long? {
        if(a.signum()<0 || b.signum()<0)return null
        return try { a.add(b).movePointRight(2).longValueExact() } catch (_:ArithmeticException){null}
    }
    private val doorRows by lazy {
        """3596|81.25806-7000,81.25806-7007,81.25806-7012|81.25806-7015,81.25806-7017,81.25806-7029,81.25806-7039,81.25806-7045,81.25806-7054,81.25806-7074,81.25806-7087,81.25806-7098
3596|81.25806-7015|81.25806-7017,81.25806-7029,81.25806-7039,81.25806-7045,81.25806-7054,81.25806-7074,81.25806-7087,81.25806-7098
3596|81.25806-7017|81.25806-7029,81.25806-7039,81.25806-7045,81.25806-7054,81.25806-7074,81.25806-7087,81.25806-7098
3596|81.25806-7029|81.25806-7039,81.25806-7045,81.25806-7054,81.25806-7074,81.25806-7087,81.25806-7098
3596|81.25806-7031|81.25806-7041,81.25806-7046,81.25806-7056,81.25806-7076,81.25806-7089,81.25806-7100
3596|81.25806-7039|81.25806-7045,81.25806-7054,81.25806-7074,81.25806-7087,81.25806-7098
3596|81.25806-7041|81.25806-7046,81.25806-7056,81.25806-7076,81.25806-7089,81.25806-7100
3596|81.25806-7042|81.25806-7057,81.25806-7061,81.25806-7078,81.25806-7091,81.25806-7102
3596|81.25806-7045|81.25806-7054,81.25806-7074,81.25806-7087,81.25806-7098
3596|81.25806-7046|81.25806-7056,81.25806-7076,81.25806-7089,81.25806-7100
3596|81.25806-7054|81.25806-7074,81.25806-7087,81.25806-7098
3596|81.25806-7056|81.25806-7076,81.25806-7089,81.25806-7100
3596|81.25806-7057|81.25806-7061,81.25806-7078,81.25806-7091,81.25806-7102
3596|81.25806-7060|81.25806-7077,81.25806-7090,81.25806-7101
3596|81.25806-7061|81.25806-7078,81.25806-7091,81.25806-7102
3596|81.25806-7062|81.25806-7080,81.25806-7092,81.25806-7107
3596|81.25806-7063|81.25806-7081,81.25806-7093,81.25806-7108
3596|81.25806-7064|81.25806-7082,81.25806-7094,81.25806-7109
3596|81.25806-7074|81.25806-7087,81.25806-7098
3596|81.25806-7076|81.25806-7089,81.25806-7100
3596|81.25806-7077|81.25806-7090,81.25806-7101
3596|81.25806-7078|81.25806-7091,81.25806-7102
3596|81.25806-7080|81.25806-7092,81.25806-7107
3596|81.25806-7081|81.25806-7093,81.25806-7108
3596|81.25806-7082|81.25806-7094,81.25806-7109
3596|81.25806-7087|81.25806-7098
3596|81.25806-7089|81.25806-7100
3596|81.25806-7090|81.25806-7101
3596|81.25806-7091|81.25806-7102
3596|81.25806-7092|81.25806-7107
3596|81.25806-7093|81.25806-7108
3596|81.25806-7094|81.25806-7109
3600|81.25806-7001,81.25806-7008,81.25806-7014|81.25806-7016,81.25806-7018,81.25806-7030,81.25806-7040,81.25806-7053,81.25806-7073,81.25806-7086,81.25806-7097
3600|81.25806-7016|81.25806-7018,81.25806-7030,81.25806-7040,81.25806-7053,81.25806-7073,81.25806-7086,81.25806-7097
3600|81.25806-7018|81.25806-7030,81.25806-7040,81.25806-7053,81.25806-7073,81.25806-7086,81.25806-7097
3600|81.25806-7030|81.25806-7040,81.25806-7053,81.25806-7073,81.25806-7086,81.25806-7097
3600|81.25806-7040|81.25806-7053,81.25806-7073,81.25806-7086,81.25806-7097
3600|81.25806-7043|81.25806-7055,81.25806-7075,81.25806-7088,81.25806-7099
3600|81.25806-7053|81.25806-7073,81.25806-7086,81.25806-7097
3600|81.25806-7055|81.25806-7075,81.25806-7088,81.25806-7099
3600|81.25806-7073|81.25806-7086,81.25806-7097
3600|81.25806-7075|81.25806-7088,81.25806-7099
3600|81.25806-7086|81.25806-7097
3600|81.25806-7088|81.25806-7099""".lines().map{it.split('|')}
    }
    fun door(part:String):String? {
        if(!Regex("81[.]25806-[0-9]{4}|8125806[0-9]{4}").matches(part))return null
        val number="81.25806-"+part.takeLast(4)
        val hits=doorRows.filter{number in it[1].split(',')}
        if(hits.isEmpty())return null
        return hits.joinToString("\n"){row->
            val side=if(row[0]=="3596") "водителя" else "пассажира"
            "MAN · дверь $side · статья ${row[0]} · $number\nСписок замен по таблице · "+row[2].replace(",",", ")
        }
    }
}
