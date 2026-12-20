package ru.traksos.minidiagnostic

/** Scan catalogue neighbours only. Never used for addressing or decoding. */
internal object HdProfileNeighbours {
    private data class Group(val code: String, val id: String, val variants: Map<String,String>)
    private val byName = listOf(
        Group("NGT", "18DAF10101", mapOf(
            "8hdmb_ngt_1" to "1",
            "9hdmb_ngt_bus_1027" to "1"
        )),
        Group("RCM", "18DAF10F", mapOf(
            "9hdmb_rcm_00000e" to "1",
            "9hdmb_rcm_000014" to "1"
        )),
        Group("CGW", "18DAF125", mapOf(
            "8hdmb_cgw_1" to "1",
            "9hdmb_cgw_all" to "1",
            "8hdmb_bus_cgw_1" to "1",
            "9hdmb_bus_cgw_020109" to "1",
            "9hdmb_cgw_citaro_e_020508" to "1"
        )),
        Group("MSF", "18DAF131", mapOf(
            "8hdmb_msf_1" to "1",
            "9hdmb_msf_00010a" to "1"
        )),
        Group("MUX3", "18DAF18C", mapOf(
            "9hdmb_unimog_mux3_000001" to "1",
            "8hdmb_bus_mux3_1" to "1",
            "9hdmb_bus_mux3_000001" to "1"
        )),
        Group("TCC", "18DAF197", mapOf(
            "8hdmb_tcc_1" to "1",
            "9hdmb_tcc_all" to "1"
        )),
        Group("MS", "18DAF198", mapOf(
            "8hdmb_ms_1" to "1",
            "9hdmbbus_ms_all" to "1"
        )),
        Group("VRDU", "18DAF1E8", mapOf(
            "8hdmb_vrdu_1" to "1",
            "8hdmb_bus_vrdu_1" to "1"
        )),
        Group("COM", "18DAF1FC", mapOf(
            "8hdmb_com_1" to "1",
            "9hdmb_com_all" to "1",
            "9hdmb_com_000004" to "1"
        )),
        Group("TP", "18DAF1FD", mapOf(
            "9hdmb_tp_000002" to "1",
            "9hdmb_tp_all" to "1"
        )),
        Group("CCIOM", "18DAF220", mapOf(
            "9hdvolvo_cciom_1" to "1",
            "9hdrenault_cciom_1" to "1"
        )),
        Group("FCIOM", "18DAF221", mapOf(
            "9hdvolvo_fciom_1" to "1",
            "9hdrenault_fciom_1" to "1"
        )),
        Group("RCIOM", "18DAF222", mapOf(
            "8hdvolvo_rciom_1" to "1",
            "9hdrenault_rciom_1" to "1"
        )),
        Group("WRG", "18DAF226", mapOf(
            "9hdvolvo_wrg_1" to "1",
            "9hdrenault_wrg_1" to "1"
        )),
        Group("FAS", "18DAF230", mapOf(
            "8hdvolvo_fas_1" to "1",
            "8hdrenault_fas_1" to "1"
        )),
        Group("CIOM", "18DAF240", mapOf(
            "9hdvolvo_ciom_1" to "1",
            "9hdrenault_ciom_1" to "1"
        )),
        Group("TGW", "18DAF241", mapOf(
            "9hdvolvo_tgw_1" to "1",
            "9hdrenault_tgw_1" to "1"
        )),
        Group("SRS", "18DAF253", mapOf(
            "9hdvolvo_srs_1" to "1",
            "9hdrenault_srs_1" to "1"
        )),
        Group("HMIIOM", "18DAF260", mapOf(
            "8hdvolvo_hmiiom_1" to "1",
            "9hdrenault_hmiiom_1" to "1"
        )),
        Group("SID", "18DAF262", mapOf(
            "9hdvolvo_sid_1" to "1",
            "9hdrenault_sid_1" to "1"
        )),
        Group("VS", "18DAF263", mapOf(
            "9hdvolvo_vs_1" to "1",
            "9hdrenault_vs_1" to "1"
        )),
        Group("AUDIO", "18DAF280", mapOf(
            "9hdvolvo_audio_1" to "1",
            "9hdrenault_audio_1" to "1"
        )),
        Group("DDM", "18DAF2A0", mapOf(
            "9hdvolvo_ddm_1" to "1",
            "9hdrenault_ddm_1" to "1"
        )),
        Group("PDM", "18DAF2A1", mapOf(
            "9hdvolvo_pdm_1" to "1",
            "9hdrenault_pdm_1" to "1"
        )),
        Group("LECM", "18DAF2A2", mapOf(
            "9hdvolvo_lecm_1" to "1",
            "9hdrenault_lecm_1" to "1"
        )),
        Group("ALARM", "18DAF2C0", mapOf(
            "9hdvolvo_alarm_1" to "1",
            "9hdrenault_alarm_1" to "1"
        )),
        Group("MID141", "8D", mapOf(
            "9hdvolvomid141_pid" to "1",
            "9hdrenaultmid141" to "1, 2",
            "9hdvolvobus_mid141_dynafleetgateway_1" to "1, 2, 3"
        )),
        Group("MID146", "92", mapOf(
            "9hdvolvomid146_pid" to "1",
            "9hdrenaultmid146" to "1, 2"
        )),
        Group("MID163", "A3", mapOf(
            "9hdvolvomid163_fe_fl" to "1",
            "9hdvolvomid163_pid" to "1",
            "9hdrenaultmid163" to "1, 2"
        )),
        Group("MID166", "A6", mapOf(
            "9hdvolvomid166_pid" to "1",
            "9hdrenaultmid166" to "1, 2"
        )),
        Group("MID184", "B8", mapOf(
            "9hdvolvo_mid184_fl_fe_1" to "1",
            "9hdvolvomid184_pid" to "1",
            "9hdrenaultmid184" to "1, 2"
        )),
        Group("MID203", "CB", mapOf(
            "9hdvolvomid203_pid" to "1",
            "9hdrenaultmid203" to "1, 2",
            "9hdvolvobus_mid203_dynafleet_1" to "1, 2, 3"
        )),
        Group("MID214", "D6", mapOf(
            "9hdvolvomid214_fe_fl" to "1",
            "9hdvolvomid214_pid" to "1",
            "9hdrenaultmid214" to "1, 2"
        )),
        Group("MID219", "DB", mapOf(
            "9hdvolvomid219_pid" to "1",
            "9hdrenaultmid219" to "1, 2"
        )),
        Group("MID231", "E7", mapOf(
            "9hdvolvomid231_pid" to "1",
            "9hdrenaultmid231" to "1, 2"
        )),
        Group("MID232", "E8", mapOf(
            "9hdvolvomid232_pid" to "1",
            "9hdrenaultmid232" to "1, 2"
        )),
        Group("MUX1", "18DAF121", mapOf(
            "8hdmb_bus_mux1_1" to "1",
            "9hdmb_bus_mux1_000401" to "1"
        )),
        Group("MUX2", "18DAF147", mapOf(
            "8hdmb_bus_mux2_1" to "1",
            "9hdmb_bus_mux2_000401" to "1"
        )),
        Group("MUX4", "18DAF18D", mapOf(
            "8hdmb_bus_mux4_1" to "1",
            "9hdmb_bus_mux4_000001" to "1"
        )),
        Group("MUX5", "18DAF18E", mapOf(
            "8hdmb_bus_mux5_1" to "1",
            "9hdmb_bus_mux5_000001" to "1"
        )),
        Group("DCM1", "18DAF1EC", mapOf(
            "8hdmb_dcm1_city" to "1",
            "9hdmb_bus_dcm1_000200" to "1"
        ))
    ).flatMap { group -> group.variants.keys.map { it to group } }.toMap()

    fun contains(name: String) = name in byName

    fun describe(name: String): String {
        val group = byName[name] ?: return ""
        val others = group.variants.filterKeys { it != name }.entries.joinToString { (profile, sim) ->
            "$profile (Sim $sim)"
        }
        return "\nСовпадение по ${group.code} и ID каталога ${group.id} · $others" +
            "\nСовместимость форматов ответа не установлена."
    }
}
