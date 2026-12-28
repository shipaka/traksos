package ru.traksos.minidiagnostic

/** Only lengths and record counts, never VIN or payload. Mini v11 Scania G, 25 Dec.
 * null means *255. A complete *87 0 is represented by 0. No row generates TX. */
internal object MiniChannelEvidence {
    data class Sample(val opening:String,val identityBytes:Int,val records:Int?){
        val response get()=opening.split('_')[4]
    }
    val g2011=listOf(
        Sample("*66A_1_250_18DA00FA_18DAFA00_000_0",376,9),
        Sample("*66A_1_250_18DA0BFA_18DAFA0B_000_0",193,13),
        Sample("*66A_1_250_18DA17FA_18DAFA17_000_0",263,2),
        Sample("*66A_1_250_18DA2FFA_18DAFA2F_000_0",224,1),
        Sample("*66A_1_250_18DA30FA_18DAFA30_000_0",212,0),
        Sample("*66A_1_250_18DA1EFA_18DAFA1E_000_0",130,5),
        Sample("*66A_1_250_18DA27FA_18DAFA27_000_0",154,3),
        Sample("*66A_1_250_18DA03FA_18DAFA03_000_0",0,null),
        Sample("*66A_1_250_18DA10FA_18DAFA10_000_0",0,null),
        Sample("*66A_1_250_18DA19FA_18DAFA19_000_0",117,6),
        Sample("*66A_1_250_18DA1DFA_18DAFA1D_000_0",0,null),
        Sample("*66A_1_250_18DA21FA_18DAFA21_000_0",0,null),
        Sample("*66A_1_250_18DA28FA_18DAFA28_000_0",0,null),
        Sample("*66A_1_250_18DA2AFA_18DAFA2A_000_0",0,null),
        Sample("*66A_1_250_18DA2CFA_18DAFA2C_000_0",0,null),
        Sample("*66A_1_250_18DA2EFA_18DAFA2E_000_0",0,null),
        Sample("*66A_1_250_18DA44FA_18DAFA44_000_0",0,null),
        Sample("*66A_1_250_18DA45FA_18DAFA45_000_0",0,null),
        Sample("*66A_1_250_18DA64FA_18DAFA64_000_0",0,null),
        Sample("*66A_1_250_18DA04FA_18DAFA04_000_0",0,null),
        Sample("*66A_1_250_18DA01FA_18DAFA01_000_0",0,null),
        Sample("*66A_1_250_18DADCFA_18DAFADC_000_0",0,null),
        Sample("*66A_1_250_18DAE6FA_18DAFAE6_000_0",0,null),
        Sample("*66A_1_250_18DAE8FA_18DAFAE8_000_0",0,null),
        Sample("*66A_1_250_18DAF0FA_18DAFAF0_000_0",0,null),
        Sample("*66A_1_250_18DAF3FA_18DAFAF3_000_0",0,null),
        Sample("*66A_1_250_18DAFBFA_18DAFAFB_000_0",0,null)
    )
    private val byOpening=g2011.associateBy{it.opening}
    private val complete by lazy { MiniAutocomMatrix.rows.filter{it.state=="full"}
        .groupBy{listOf(it.family,it.sim,it.speed.toString(),it.id)} }
    fun matches(p:CdpBtBenchProfile):List<MiniAutocomMatrix.Row>{
        val k=CdpRouteMatch.key(p) ?: return emptyList()
        return complete[listOf(k.family,k.sim,k.speed.toString(),k.response)].orEmpty()
    }
    fun field(p:CdpBtBenchProfile)=byOpening[p.opening]
    fun note(p:CdpBtBenchProfile):String {
        val sample=field(p)
        if(sample!=null)return "Scania G 2011 · совпадает открытие. Ответ идентификации — "+sample.identityBytes+
            " байт после 5A 80. Записей тогда — "+(sample.records?.toString() ?: "нет ответа")+"."
        return when(p){
            CdpBtBenchProfile.TEBS_E_FRONT -> "USB и Bluetooth · 66B F1 принят, после 606T нет кадра. ISO 7638, контакты 6/7. На USB вариант E8 также без кадра. У Knorr ответил другой протокол 66C (4F0/4F1)."
            CdpBtBenchProfile.ISUZU_F_ENGINE,CdpBtBenchProfile.ISUZU_N_ENGINE ->
                "В каталоге 4HK1TC есть идентификация 1A 9A. Привязка к этому исполнению 4HK1 не установлена."
            CdpBtBenchProfile.VOLVO_FH4_ENGINE,CdpBtBenchProfile.VOLVO_FH4_EBS ->
                "Открытие содержит 22 F1 91. Ожидается 62 F1 91 с данными. Совпадения по семейству, SIM, скорости и адресу ответа · "+
                    matches(p).joinToString { it.make+" × "+it.count }+". Общая распиновка не доказана."
            else -> ""
        }
    }
}
