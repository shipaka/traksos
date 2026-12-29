package ru.traksos.minidiagnostic

// 640 source variants in stable Mini-528 order. IDs are text, including leading zeroes.
// Role hints: J1587 M070+ and Volvo FH/FM wiring diagram, component index p.121.
// https://cargeek.live/docs/Volvo_FH_FM_Wiring_Diagram.pdf#page=121
// Opening strings below are comparison evidence from the field/bench, never a sender.
internal val miniProfileData = listOf(
"""Allison|8hdallison_gen5_styr|1|18DAF903|6*_1_500_*||КПП|key|0
Allison|8hdallison_gen5_styr|2|18DAF9031|6*_1_250_*||КПП|key|0
MAN|8hdman_ebs5|1|0B|68_1_250_*||Тормоза|key|0
MAN|8hdman_ebs5|2|2AA|4B_03_81_2A_F0_3E||Тормоза|conflict|0
MAN|8hdman_mms_1|1|4C|68_1_250_*|||key|0
MAN|8hdman_obdu_1|1|FB|4B_03_81_FB_F0_3E||OBDU|k3|0
MAN|8hdman_rom2_1|1|2A|68_1_250_*|||key|0
MAN|8hdmanlgs_euro6_1|1|E8|68_1_250_*|||key|0
MAN|8hdmanlgs_euro6_1|1|E81|68_1_250_*|||key|0
MAN|8hdmanlgs_euro6_1|2|E8|68_1_250_*|||key|0
MAN|8hdmanlgs_euro6_1|2|E81|68_1_250_*|||key|0
MAN|8hdmanptm5_1|1|27|68_1_250_*|||key|0
MAN|8hdmanrasec_1|1|31|4B_03_80_31_F0_01_3E||RASEC|k3|0
MAN|8hdmanserviceresetptm_1|1|277|68_1_250_*|||excluded|0
MAN|8hdmanserviceresetptm_1|2|200|4B_03_81_20_F0_3E|||excluded|0
MAN|9hdman_it3_1|1|11|68_1_250_*|||key|0
MAN|9hdman_nonox_1|1|3D1|68_1_250_*|||key|0
MAN|9hdman_rom_1|1|2A|68_1_250_*|||key|0
MAN|9hdman_tbm2_1|1|FB1|68_1_250_*|||key|0
MAN|9hdmanadbluev28bosch_1|1|3D|68_1_250_*||Нейтрализация|key|0
MAN|9hdmanairtronicd2d4_eberspracher_1_tgx_1|1|9C|4B_03_81_9C_F0_3E|TGX|Airtronic D2/D4|k3|0
MAN|9hdmanbhtc_tgx_1|1|98|4B_03_80_98_F0_01_3E|TGX|BHTC|k3|0
MAN|9hdmand5w_sc_tgx_1|1|9A|4B_03_81_9A_F0_3E|TGX|D5W SC|k3|0
MAN|9hdmanecas2wabco_tgx_1|1|38|4B_03_81_38_F0_3E|TGX|ECAS2 WABCO|k3|0
MAN|9hdmanecas2wabco_tgxcan_1|1|2F|68_1_250_*|TGX|Подвеска|key|0
MAN|9hdmanedc17_1|1|100|68_1_250_*||Двигатель|key|0
MAN|9hdmanedc7_6cyl_tgx_1|1|10|4B_03_81_10_F0_3E|TGX|EDC7, 6 цилиндров|k3|0
MAN|9hdmanedc7c32v35v8_1|1|14|4B_03_81_14_F0_3E||EDC7 C32 V35 V8|k3|0
MAN|9hdmanehla_can_1|1|388|68_1_250_*|||key|0
MAN|9hdmanffr_step11_tgx_1|1|20|4B_03_80_20_F0_01_3E|TGX|FFR Step 11|k3|0
MAN|9hdmanhydrodrive_1|1|1B|4B_03_80_1B_F0_01_3E||HydroDrive|k3|0
MAN|9hdmaninst_highline_tgx_1|1|61|4B_03_83_61_F0_30_3E_01|TGX|Highline, приборы|k3|0
MAN|9hdmanintarder|1|2D|4B_03_81_2D_F0_3E||Intarder|k3|0
MAN|9hdmanksm_1|1|D0|4B_03_81_D0_F0_3E||KSM|k3|0
MAN|9hdmanlgs_can_1|1|E8|68_1_250_*|||key|0
MAN|9hdmanpritarder_1|1|2C|4B_03_80_2C_F0_01_3E||Pritarder|k3|0
MAN|9hdmanptm_1|1|27|68_1_250_*|||key|0
MAN|9hdmanservicereset_1|1|200|4B_03_81_20_F0_3E|||excluded|0
MAN|9hdmanserviceresetptm_1|1|277|68_1_250_*|||excluded|0
MAN|9hdmantpm_1|1|33|68_1_250_*||Давление в шинах|key|0
MAN|9hdmantuer_trw_tgx_1|1|A8|4B_03_81_A8_F0_3E|TGX|Дверь TRW|k3|0
MAN|9hdmanzbr2_tgx_1|1|21|4B_03_81_21_F0_3E|TGX|ZBR2|k3|0
Mercedes-Benz|8hdmb_acm_2|1|18DAF13D|6*_1_500_*||Нейтрализация|key|0
Mercedes-Benz|8hdmb_acm_2|2|18DAF13D|6*_1_500_*||Нейтрализация|key|0
Mercedes-Benz|8hdmb_bus_acm_1|1|18DAF13D|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_cgw_1|1|18DAF125|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_clcs_city|1|18DAF12F|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_cpc_1|1|18DAF100|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_ebs_1|1|18DAF10B|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_mcm_1|1|18DAF101|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_mux1_1|1|18DAF121|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_mux2_1|1|18DAF147|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_mux3_1|1|18DAF18C|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_mux4_1|1|18DAF18D|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_mux5_1|1|18DAF18E|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_bus_vrdu_1|1|18DAF1E8|6*_1_500_*|||excluded|0
Mercedes-Benz|8hdmb_cds_1|1|18DAF1E5|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_cgw_1|1|18DAF125|6*_1_500_*||Шлюз|key|0
Mercedes-Benz|8hdmb_clcs_1|1|18DAF12F|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_clcs_2|1|18DAF12F|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_com_1|1|18DAF1FC|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_cpc_1|1|18DAF100|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_dcm1_city|1|18DAF1EC|6*_1_500_*||Двери|excluded|0
Mercedes-Benz|8hdmb_dcm2_city|1|18DAF1ED|6*_1_500_*||Двери|excluded|0
Mercedes-Benz|8hdmb_dcm3_city|1|18DAF1E9|6*_1_500_*||Двери|excluded|0
Mercedes-Benz|8hdmb_eapu_1|1|18DAF130|6*_1_500_*||Подготовка воздуха|key|0
Mercedes-Benz|8hdmb_ebs_1|1|18DAF10B|6*_1_500_*||Тормоза|key|0
Mercedes-Benz|8hdmb_icuc_1|1|18DAF117|6*_1_500_*||Приборы|key|0
Mercedes-Benz|8hdmb_ith_1|1|18DAF13A|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_mcm_1|1|18DAF101|6*_1_500_*||Двигатель|key|0
Mercedes-Benz|8hdmb_mpc_1|1|18DAF17F|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_mpc_1|2|18DAF17F|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_ms_1|1|18DAF198|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_msf_1|1|18DAF131|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_mux1_2_3_1|1|21|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_mux1_2_3_1|1|47|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_mux1_2_3_2|1|18DAF18C|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_ngt_1|1|18DAF10101|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_ppc_1|1|18DAF111|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_psm_1|1|18DAF1E6|6*_1_500_*|||key|0""",
"""Mercedes-Benz|8hdmb_rdf_1|1|18DAF12A|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_rdf_1|2|18DAF12A|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_sas_1|1|18DAF113|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_ssam_sca_1|1|18DAF121|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_tcc_1|1|18DAF197|6*_1_500_*|||key|0
Mercedes-Benz|8hdmb_tcm_1|1|18DAF103|6*_1_500_*||КПП|key|0
Mercedes-Benz|8hdmb_tcm_bus_1|1|18DAF103|6*_1_500_*||КПП|excluded|0
Mercedes-Benz|8hdmb_tcm_city|1|18DAF103|6*_1_500_*||КПП|excluded|0
Mercedes-Benz|8hdmb_tcm_city|1|18DAF1031|6*_1_500_*||КПП|excluded|0
Mercedes-Benz|8hdmb_tcm_city|2|18DAF103|6*_1_500_*||КПП|excluded|0
Mercedes-Benz|8hdmb_tcm_city|2|18DAF1031|6*_1_500_*||КПП|excluded|0
Mercedes-Benz|8hdmb_tco_1|1|18DAF1EE|6*_1_500_*||Тахограф|key|0
Mercedes-Benz|8hdmb_tpm_1|1|18DAF133|6*_1_500_*||Давление в шинах|key|0
Mercedes-Benz|8hdmb_tpm_1|2|18DAF133|6*_1_500_*||Давление в шинах|key|0
Mercedes-Benz|8hdmb_vrdu_1|1|18DAF1E8|6*_1_500_*|||key|0
Mercedes-Benz|8hdmbskrzhe|1|9D|25_07_*|||key|0
Mercedes-Benz|9hdmb_abs_00000d|1|18DAF10B|6*_1_500_*||Тормоза|key|0
Mercedes-Benz|9hdmb_api1_000201|1|18DAF1F7|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_api2_000201|1|18DAF1F6|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_asa_000005|1|18DAF138|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_ata_all|1|18DAF11D|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_atc_00000b|1|18DAF1E7|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_beso_000003|1|18DAF180|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm01_000500|1|18DAF165|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm02_000500|1|18DAF166|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm03_000500|1|18DAF167|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm04_000500|1|18DAF168|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm05_000500|1|18DAF169|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm06_000500|1|18DAF16A|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm07_000500|1|18DAF16B|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm08_000500|1|18DAF16C|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm13_000500|1|18DAF171|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm14_000500|1|18DAF172|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm15_000500|1|18DAF173|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bm16_000500|1|18DAF174|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bms_000503|1|18DAF1F3|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_bus_cgw_020109|1|18DAF125|6*_1_500_*|||excluded|0
Mercedes-Benz|9hdmb_bus_dcm1_000200|1|18DAF1EC|6*_1_500_*|||excluded|0
Mercedes-Benz|9hdmb_bus_mux1_000401|1|18DAF121|6*_1_500_*|||excluded|0
Mercedes-Benz|9hdmb_bus_mux2_000401|1|18DAF147|6*_1_500_*|||excluded|0
Mercedes-Benz|9hdmb_bus_mux3_000001|1|18DAF18C|6*_1_500_*|||excluded|0
Mercedes-Benz|9hdmb_bus_mux4_000001|1|18DAF18D|6*_1_500_*|||excluded|0
Mercedes-Benz|9hdmb_bus_mux5_000001|1|18DAF18E|6*_1_500_*|||excluded|0
Mercedes-Benz|9hdmb_bus_smux_000000|1|18DAF148|6*_1_500_*|||excluded|0
Mercedes-Benz|9hdmb_ccc_000707|1|18DAF197|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_ccu_000002|1|18DAF14E|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_cds_all|1|18DAF1E5|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_cgw_all|1|18DAF125|6*_1_500_*||Шлюз|key|0
Mercedes-Benz|9hdmb_cgw_citaro_e_020508|1|18DAF125|6*_1_500_*||Шлюз|key|0
Mercedes-Benz|9hdmb_clcr_000107|1|18DAF140|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_com_000004|1|18DAF1FC|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_com_all|1|18DAF1FC|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_cpc_all|1|18DAF100|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_cpc_citaro_e_022207|1|18DAF100|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_ctp_000002|1|18DAF14A|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_dcl1_000002|1|18DAF1E1|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_dcmd_000005|1|18DAF1EC|6*_1_500_*||Двери|key|0
Mercedes-Benz|9hdmb_dcmp_000005|1|18DAF1ED|6*_1_500_*||Двери|key|0
Mercedes-Benz|9hdmb_eapu_000108|1|18DAF130|6*_1_500_*||Подготовка воздуха|key|0
Mercedes-Benz|9hdmb_eapu_00010f|1|18DAF130|6*_1_500_*||Подготовка воздуха|key|0
Mercedes-Benz|9hdmb_edcu_000504|1|18DAF1EF|6*_1_500_*||Двигатель|key|0
Mercedes-Benz|9hdmb_ehps_000008|1|18DAF108|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_eis_000007|1|18DAF134|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_fnpd_00000b|1|18DAF179|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_hus_000007|1|18DAF154|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_hvac_02000d|1|18DAF119|6*_1_500_*||Климат|key|0
Mercedes-Benz|9hdmb_hvac_all|1|18DAF119|6*_1_500_*||Климат|key|0
Mercedes-Benz|9hdmb_ibh_000401|1|18DAF13A|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_ic_00030b|1|18DAF117|6*_1_500_*||Приборы|key|0
Mercedes-Benz|9hdmb_icm_0003|1|18DAF12E|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_ics_000003|1|18DAF128|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_icuc_000017|1|18DAF117|6*_1_500_*||Приборы|key|0
Mercedes-Benz|9hdmb_icuc_all|1|18DAF117|6*_1_500_*||Приборы|key|0
Mercedes-Benz|9hdmb_mdd_000003|1|18DAF17C|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_mdp_000003|1|18DAF17D|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_msf_00010a|1|18DAF131|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_mux6_000002|1|18DAF18F|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_ngt_bus_1027|1|18DAF10101|6*_1_500_*|||excluded|0
Mercedes-Benz|9hdmb_psm_020008|1|18DAF1E6|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_rcm_00000e|1|18DAF10F|6*_1_500_*|||key|0""",
"""Mercedes-Benz|9hdmb_rcm_000014|1|18DAF10F|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_rkm_000002|1|18DAF18A|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_sas_000002|1|18DAF113|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_sch_000354|1|18DAF147|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_srrr_000008|1|18DAF185|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_srs_00000a|1|18DAF153|6*_1_500_*||SRS|key|0
Mercedes-Benz|9hdmb_tcc_all|1|18DAF197|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_tco_000206|1|18DAF1EE|6*_1_500_*||Тахограф|key|0
Mercedes-Benz|9hdmb_tco_all|1|18DAF1EE|6*_1_500_*||Тахограф|key|0
Mercedes-Benz|9hdmb_tp_000002|1|18DAF1FD|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_tp_all|1|18DAF1FD|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_unimog_mux1_000401|1|21|6*_1_500_*|Unimog||key|0
Mercedes-Benz|9hdmb_unimog_mux2_200|1|47|6*_1_500_*|Unimog||key|0
Mercedes-Benz|9hdmb_unimog_mux3_000001|1|18DAF18C|6*_1_500_*|Unimog||key|0
Mercedes-Benz|9hdmb_unimog_stcu_0001|1|18DAF1D0|6*_1_500_*|Unimog||key|0
Mercedes-Benz|9hdmb_vccu_000008|1|18DAF149|6*_1_500_*|||key|0
Mercedes-Benz|9hdmb_wspc_000001|1|18DAF14C|6*_1_500_*|||key|0
Renault Trucks|8hdrenault_acm_eu6_1|1|18DAF211|68_1_500_*||Нейтрализация|can|0
Renault Trucks|8hdrenault_apm_1|1|18DAF223|68_1_500_*||Подготовка воздуха|can|0
Renault Trucks|8hdrenault_ccm_1|1|18DAF298|68_1_500_*|||can|0
Renault Trucks|8hdrenault_dti11_1|1|18DAF210|68_1_500_*||Двигатель|can|0
Renault Trucks|8hdrenault_dti13_1|1|18DAF210|68_1_500_*||Двигатель|can|0
Renault Trucks|8hdrenault_dti8_1|1|18DAF210|68_1_500_*||Двигатель|can|0
Renault Trucks|8hdrenault_ebs_1|1|18DAF228|68_1_500_*||Тормоза|can|0
Renault Trucks|8hdrenault_ebs_1|2|18DAF228|68_1_500_*||Тормоза|can|0
Renault Trucks|8hdrenault_fas_1|1|18DAF230|68_1_500_*|||can|0
Renault Trucks|8hdrenault_fls_1|1|18DAF252|68_1_500_*|||can|0
Renault Trucks|8hdrenault_fls_1|2|18DAF252|68_1_500_*|||can|0
Renault Trucks|8hdrenault_ic_1|1|18DAF261|68_1_500_*||Приборы|can|0
Renault Trucks|8hdrenault_lpos_1|1|18DAF251|68_1_500_*|||can|0
Renault Trucks|8hdrenault_lpos_1|2|18DAF251|68_1_500_*|||can|0
Renault Trucks|8hdrenault_tecu_1|1|18DAF218|68_1_500_*||КПП|can|0
Renault Trucks|8hdrenault_vmcu_1|1|18DAF224|68_1_500_*|||can|0
Renault Trucks|9hdren_adblue_mid233_dxi11|1|E9|*||MID 233 Нейтрализация|mid|0
Renault Trucks|9hdren_adblue_mid233_dxi11|2|E9|*||MID 233 Нейтрализация|mid|0
Renault Trucks|9hdren_adblue_mid233_dxi13|1|E9|*||MID 233 Нейтрализация|mid|0
Renault Trucks|9hdren_adblue_mid233_dxi13|2|E9|*||MID 233 Нейтрализация|mid|0
Renault Trucks|9hdren_adblue_mid233_dxi5|1|E9|*||MID 233 Нейтрализация|mid|0
Renault Trucks|9hdren_adblue_mid233_dxi5|2|E9|*||MID 233 Нейтрализация|mid|0
Renault Trucks|9hdren_ebsbasic_4x2_rigid|1|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_4x2_rigid|2|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_4x2_tractor|1|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_4x2_tractor|2|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_6x2_rigid|1|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_6x2_rigid|2|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_6x2_tractor|1|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_6x2_tractor|2|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_kerax_4x2_4|1|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_kerax_4x2_4|2|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_kerax_6x4_6|1|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_kerax_6x4_6|2|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_kerax_8x4|1|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_kerax_8x4|2|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_plus_kerax_4x2_4|1|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_plus_kerax_4x2_4|2|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_plus_kerax_6x4|1|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_plus_kerax_6x4|2|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_plus_kerax_8x4|1|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsbasic_plus_kerax_8x4|2|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsfull_4x2_tractor|1|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsfull_4x2_tractor|2|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsfull_6x2_tractor|1|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsfull_6x2_tractor|2|88|*||Тормоза|key|0
Renault Trucks|9hdren_ebsfull_kerax_4x2_4|1|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsfull_kerax_4x2_4|2|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsfull_kerax_6x4|1|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ebsfull_kerax_6x4|2|88|*|Kerax|Тормоза|key|0
Renault Trucks|9hdren_ecs3_1|1|96|*||Подвеска|key|0
Renault Trucks|9hdren_ecs3_1|2|96|*||Подвеска|key|0
Renault Trucks|9hdren_ecs3_2|1|96|*||Подвеска|key|0
Renault Trucks|9hdren_ecs3_2|2|96|*||Подвеска|key|0
Renault Trucks|9hdren_ecs3_3|1|96|*||Подвеска|key|0
Renault Trucks|9hdren_ecs3_3|2|96|*||Подвеска|key|0
Renault Trucks|9hdren_ecs3_4|1|96|*||Подвеска|key|0
Renault Trucks|9hdren_ecs3_4|2|96|*||Подвеска|key|0
Renault Trucks|9hdren_ecs3_5|1|96|*||Подвеска|key|0
Renault Trucks|9hdren_ecs3_5|2|96|*||Подвеска|key|0
Renault Trucks|9hdren_mid128_db_d11a_1|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11a_1|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11a_2|1|80|*||MID 128 Двигатель №1|mid|0""",
"""Renault Trucks|9hdren_mid128_db_d11a_2|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11b_1|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11b_1|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11b_2|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11b_2|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11c_1|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11c_1|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11c_2|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d11c_2|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d12d_1|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d12d_1|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d13ac_1|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d13ac_1|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d13ac_2|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d13ac_2|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d13b_1|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d13b_1|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d13b_2|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d13b_2|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d5_1|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d5_1|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d7_1|1|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid128_db_d7_1|2|80|*||MID 128 Двигатель №1|mid|0
Renault Trucks|9hdren_mid140_1|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_1|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_10|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_10|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_11|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_11|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_12|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_12|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_13|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_13|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_14|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_14|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_2|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_2|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_3|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_3|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_4|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_4|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_5|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_5|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_6|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_6|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_7|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_7|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_8|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_8|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_9|1|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid140_9|2|8C|*||MID 140 Приборная панель|mid|0
Renault Trucks|9hdren_mid185_1|0|B9|*||MID 185|mid|0
Renault Trucks|9hdren_mid185_1|1|B9|*||MID 185|mid|0
Renault Trucks|9hdren_mid185_1|2|B9|*||MID 185|mid|0
Renault Trucks|9hdren_service_magnum_premium|1|B9|*|Magnum/Premium||excluded|0
Renault Trucks|9hdren_service_magnum_premium|2|B9|*|Magnum/Premium||excluded|0
Renault Trucks|9hdrenault_acm_dseries_1|1|18DAF211|68_1_500_*|D series|Нейтрализация|can|0
Renault Trucks|9hdrenault_alarm_1|1|18DAF2C0|68_1_500_*|||can|0
Renault Trucks|9hdrenault_audio_1|1|18DAF280|68_1_500_*|||can|0
Renault Trucks|9hdrenault_bbm_1|1|18DAF2E6|68_1_500_*|||can|0
Renault Trucks|9hdrenault_cciom_1|1|18DAF220|68_1_500_*|||can|0
Renault Trucks|9hdrenault_ciom_1|1|18DAF240|68_1_500_*|||can|0
Renault Trucks|9hdrenault_dacu_1|1|18DAF250|68_1_500_*|||can|0
Renault Trucks|9hdrenault_ddm_1|1|18DAF2A0|68_1_500_*|||can|0
Renault Trucks|9hdrenault_fciom_1|1|18DAF221|68_1_500_*|||can|0
Renault Trucks|9hdrenault_hmiiom_1|1|18DAF260|68_1_500_*|||can|0
Renault Trucks|9hdrenault_lecm_1|1|18DAF2A2|68_1_500_*|||can|0
Renault Trucks|9hdrenault_optidriver2_at2512c|1|82|*||КПП|key|0
Renault Trucks|9hdrenault_optidriver2_at2512c|2|82|*||КПП|key|0
Renault Trucks|9hdrenault_optidriver2_vt2412b|1|82|*||КПП|key|0
Renault Trucks|9hdrenault_optidriver2_vt2412b|2|82|*||КПП|key|0
Renault Trucks|9hdrenault_pdm_1|1|18DAF2A1|68_1_500_*|||can|0
Renault Trucks|9hdrenault_rciom_1|1|18DAF222|68_1_500_*|||can|0
Renault Trucks|9hdrenault_sid_1|1|18DAF262|68_1_500_*|||can|0
Renault Trucks|9hdrenault_srs_1|1|18DAF253|68_1_500_*||SRS|can|0
Renault Trucks|9hdrenault_tacho_1|1|18DAF2EE|68_1_500_*||Тахограф|can|0
Renault Trucks|9hdrenault_tgw_1|1|18DAF241|68_1_500_*|||can|0
Renault Trucks|9hdrenault_vs_1|1|18DAF263|68_1_500_*|||can|0
Renault Trucks|9hdrenault_wrg_1|1|18DAF226|68_1_500_*|||can|0
Renault Trucks|9hdrenaultmid130|1|82|*||MID 130 Коробка передач|mid|0""",
"""Renault Trucks|9hdrenaultmid130|2|82|*||MID 130 Коробка передач|mid|0
Renault Trucks|9hdrenaultmid141|1|8D|*||MID 141|mid|0
Renault Trucks|9hdrenaultmid141|2|8D|*||MID 141|mid|0
Renault Trucks|9hdrenaultmid144|1|90|*||MID 144|mid|0
Renault Trucks|9hdrenaultmid144|2|90|*||MID 144|mid|0
Renault Trucks|9hdrenaultmid146|1|92|*||MID 146|mid|0
Renault Trucks|9hdrenaultmid146|2|92|*||MID 146|mid|0
Renault Trucks|9hdrenaultmid163|1|A3|*||MID 163|mid|0
Renault Trucks|9hdrenaultmid163|2|A3|*||MID 163|mid|0
Renault Trucks|9hdrenaultmid166|1|A6|*||MID 166|mid|0
Renault Trucks|9hdrenaultmid166|2|A6|*||MID 166|mid|0
Renault Trucks|9hdrenaultmid179|1|B3|*||MID 179|mid|0
Renault Trucks|9hdrenaultmid179|2|B3|*||MID 179|mid|0
Renault Trucks|9hdrenaultmid184|1|B8|*||MID 184|mid|0
Renault Trucks|9hdrenaultmid184|2|B8|*||MID 184|mid|0
Renault Trucks|9hdrenaultmid203|1|CB|*||MID 203|mid|0
Renault Trucks|9hdrenaultmid203|2|CB|*||MID 203|mid|0
Renault Trucks|9hdrenaultmid214|1|D6|*||MID 214|mid|0
Renault Trucks|9hdrenaultmid214|2|D6|*||MID 214|mid|0
Renault Trucks|9hdrenaultmid216|1|D8|*||MID 216|mid|0
Renault Trucks|9hdrenaultmid216|2|D8|*||MID 216|mid|0
Renault Trucks|9hdrenaultmid219|1|DB|*||MID 219|mid|0
Renault Trucks|9hdrenaultmid219|2|DB|*||MID 219|mid|0
Renault Trucks|9hdrenaultmid220|1|DC|*||MID 220|mid|0
Renault Trucks|9hdrenaultmid220|2|DC|*||MID 220|mid|0
Renault Trucks|9hdrenaultmid223|1|DF|*||MID 223|mid|0
Renault Trucks|9hdrenaultmid223|2|DF|*||MID 223|mid|0
Renault Trucks|9hdrenaultmid231|1|E7|*||MID 231|mid|0
Renault Trucks|9hdrenaultmid231|2|E7|*||MID 231|mid|0
Renault Trucks|9hdrenaultmid232|1|E8|*||MID 232|mid|0
Renault Trucks|9hdrenaultmid232|2|E8|*||MID 232|mid|0
Renault Trucks|9hdrenaultmid249|1|F9|*||MID 249|mid|0
Renault Trucks|9hdrenaultmid249|2|F9|*||MID 249|mid|0
Scania|8hdsca_coo6_coo7_1|1|18DAFA27|6A_1_250_*||Координатор|match|1
Scania|8hdscaems_emd1_1|1|18DAFA00|6A_1_500_18DA00FA_*||Двигатель|match|2
Scania|8hdscaems_emd1_1|2|1CDAFA00|6A_1_500_1CDA00FA_*||Двигатель|can|0
Scania|8hdscaocs_euro6_500k_1|1|18DAFA01|6A_1_500_*|||can|0
Scania|8hdscaocs_euro6_500k_1|2|18DAFA01|6A_1_500_*|||can|0
Scania|8hdscavis_1|1|18DAFA1E|6A_1_250_18DA1EFA_*|||match|3
Scania|8hdscavis_1|2|1CDAFA1E|6A_1_250_1CDA1EFA_*|||can|0
Scania|9hdsca_alm1_1|1|18DAFA1D|6A_1_500_*|||can|0
Scania|9hdsca_aps2_1|1|18DAFA30|6A_1_500_*||Подготовка воздуха|can|0
Scania|9hdsca_aus4_1|1|1CDAFA4C|6A_1_500_*|||can|0
Scania|9hdsca_bmu5_1|1|18DAFAF3|6A_1_250_*|||match|4
Scania|9hdsca_bwe_bci2_1|1|1CDAFAE6|6A_1_500_*|||can|0
Scania|9hdsca_c300_1|1|18DAFA4A|6A_1_500_*|||can|0
Scania|9hdsca_cms_1|1|1CDAFA47|6A_1_500_*|||can|0
Scania|9hdsca_css2_1|1|18DAFA53|6A_1_500_*|||can|0
Scania|9hdsca_cuv3_1|1|1CDAFA1E|6A_1_500_*|||can|0
Scania|9hdsca_dcs1_1|1|18DAFAEC|6A_1_500_*|||can|0
Scania|9hdsca_epb1_1|1|1CDAFA50|6A_1_500_*|||can|0
Scania|9hdsca_est1_1|1|1CDAFA38|6A_1_500_*|||can|0
Scania|9hdsca_inl2_1|1|18DAFADD|6A_1_500_18DADDFA_*|||can|0
Scania|9hdsca_inl2_1|2|1CDAFADD|6A_1_500_1CDADDFA_*|||can|0
Scania|9hdsca_mgu_1|1|18DAFAF0|6A_1_250_*|||match|5
Scania|9hdsca_pds1_1|1|18DAFAED|6A_1_500_*|||can|0
Scania|9hdscaa5_1|1|1CDAFA03|6A_1_500_*|||can|0
Scania|9hdscaahsata_1|1|18DAFA44|6A_1_250_*|||match|6
Scania|9hdscaahscts_1|1|18DAFA28|6A_1_250_*|||match|7
Scania|9hdscaahswta1_1|1|18DAFA45|6A_1_250_*|||match|8
Scania|9hdscaahswta2_1|1|18DAFA45|6A_1_500_*|||can|0
Scania|9hdscaaps1_1|1|18DAFA30|6A_1_250_*||Подготовка воздуха|match|9
Scania|9hdscaaus3_1|1|2C|6A_1_250_*|||key|0
Scania|9hdscaausm1_1|1|18DAFA2C|6A_1_250_*|||match|10
Scania|9hdscaawd_1|1|18DAFA04|6A_1_250_*|||match|11
Scania|9hdscabcs_1|1|18DAFA21|6A_1_250_*|||match|12
Scania|9hdscabwebci1_1|1|18DAFAE6|6A_1_250_*|||match|13
Scania|9hdscabws1_1|1|18DAFA2E|6A_1_250_*|||match|14
Scania|9hdscaclimateacc1_1|1|18DAFA19|6A_1_250_*||Климат|match|15
Scania|9hdscaclimateacc3_1|1|1CDAFA19|6A_1_500_*||Климат|can|0
Scania|9hdscacoo6_1|1|18DAFA27|6A_1_250_*||Координатор|match|1
Scania|9hdscacoo7_2|1|18DAFA27|6A_1_250_*||Координатор|match|1
Scania|9hdscacoo7_3|1|18DAFA27|6A_1_250_*||Координатор|match|1
Scania|9hdscacoo8_1|1|1CDAFA27|6A_1_500_*||Координатор|match|16
Scania|9hdscacss_1|1|18DAFA64|6A_1_250_*|||match|17
Scania|9hdscadis2_1|1|18DAFA2A|6A_1_250_*|||match|18
Scania|9hdscadis2_2|1|18DAFA2A|6A_1_250_*|||match|18
Scania|9hdscadis2_500k_1|1|18DAFA2A|6A_1_500_*|||can|0
Scania|9hdscaebs7_1|1|1CDAFA0B|6A_1_500_*||Тормоза|can|0
Scania|9hdscaeec3_500k_1|1|1CDAFA3D|6A_1_500_*|||can|0""",
"""Scania|9hdscaflc1_1|1|18DAFAE8|6A_1_250_*|||match|19
Scania|9hdscaflc1_500k_1|1|18DAFAE8|6A_1_500_*|||can|0
Scania|9hdscagmsopc4_1|1|18DAFA03|6A_1_250_*||КПП|match|20
Scania|9hdscagmsopc5_1|1|18DAFA03|6A_1_250_*||КПП|match|20
Scania|9hdscagmsret_1|1|18DAFA10|6A_1_250_*||КПП|match|21
Scania|9hdscagmsret_opc5_1|1|18DAFA10|6A_1_250_*||КПП|match|21
Scania|9hdscagmstms1_1|1|18DAFADC|6A_1_250_*||КПП|match|22
Scania|9hdscagmstms1_1|1|DC|6A_1_250_*||КПП|key|0
Scania|9hdscagmstms1_hybrid_1|1|18DAFADC|6A_1_250_*||КПП|match|22
Scania|9hdscagmstms1_hybrid_1|1|DC|6A_1_250_*||КПП|key|0
Scania|9hdscagmszf3_1|1|03|6A_1_250_*||КПП|key|0
Scania|9hdscagsc_1|1|18DAFADE|6A_1_500_*|||can|0
Scania|9hdscaicl2_1|1|18DAFA17|6A_1_250_*||Приборы|match|23
Scania|9hdscaicl2_2|1|18DAFA17|6A_1_250_*||Приборы|match|23
Scania|9hdscaicl3_1|1|18DAFA17|6A_1_500_*||Приборы|can|0
Scania|9hdscaicld1_1|1|18DAFA17|6A_1_250_*||Приборы|match|23
Scania|9hdscalas2_1|1|18DAFA1D|6A_1_250_*|||match|24
Scania|9hdscalas_1|1|18DAFA1D|6A_1_250_*|||match|24
Scania|9hdscaoc9_euro6_1|1|00|6A_1_250_*|||key|0
Scania|9hdscaoc9_euro6_2|1|00|6A_1_500_1CDA00FA_*|||key|0
Scania|9hdscaocs_euro6_1|1|18DAFA01|6A_1_250_*|||match|25
Scania|9hdscarti_1|1|18DAFAFB|6A_1_250_*|||match|26
Scania|9hdscasms_elc4fulluft_1|1|18DAFA2F|6A_1_250_*||Подвеска|match|27
Scania|9hdscasms_elc4fulluft_2|1|2F|6A_1_250_*||Подвеска|key|0
Scania|9hdscasms_elc4fulluft_500k_1|2|18DAFA2F|6A_1_500_18DA2FFA_*||Подвеска|can|0
Scania|9hdscasms_elc4halvluft_1|1|18DAFA2F|6A_1_250_*||Подвеска|match|27
Scania|9hdscasmselc3halvluft_1|1|18DAFA2F|6A_1_250_*||Подвеска|match|27
Scania|9hdscasmselc3halvluft_1|1|2F|6A_1_250_*||Подвеска|key|0
Scania|9hdscasmselc3helluft_1|1|18DAFA2F|6A_1_250_*||Подвеска|match|27
Scania|9hdscasmselc3helluft_1|1|2F|6A_1_250_*||Подвеска|key|0
Scania|9hdscasmselc3helluft_2|1|18DAFA2F|6A_1_250_*||Подвеска|match|27
Scania|9hdscasrc_1|1|1CDAFA7E|6A_1_500_*|||can|0
Scania|9hdscatcosc_500k_1|1|18DAFAEE|6A_1_500_*||Тахограф|can|0
Volvo|8hdvolvo_acm_eu6_1|1|18DAF211|68_1_500_*||Нейтрализация|can|0
Volvo|8hdvolvo_acm_eu6_crossover_1|1|18DAF211|68_1_500_*||Нейтрализация|can|0
Volvo|8hdvolvo_acm_eu6_crossover_1|1|1F40F211|68_1_500_*||Нейтрализация|can|0
Volvo|8hdvolvo_apm_1|1|18DAF223|68_1_500_*||Подготовка воздуха|can|0
Volvo|8hdvolvo_ccm_1|1|18DAF298|68_1_500_*|||can|0
Volvo|8hdvolvo_d11k_1|1|18DAF210|68_1_500_*||Двигатель|match|28
Volvo|8hdvolvo_d13c_fh4_1|1|18DAF210|68_1_500_*|FH4|Двигатель|match|28
Volvo|8hdvolvo_d13k_1|1|18DAF210|68_1_500_*||Двигатель|match|28
Volvo|8hdvolvo_d8k_1|1|18DAF210|68_1_500_*||Двигатель|match|28
Volvo|8hdvolvo_d8k_1|1|1F40F210|68_1_500_*||Двигатель|can|0
Volvo|8hdvolvo_ebs_1|1|18DAF228|68_1_500_*||Тормоза|match|29
Volvo|8hdvolvo_ebs_1|2|18DAF228|68_1_500_*||Тормоза|can|0
Volvo|8hdvolvo_fas_1|1|18DAF230|68_1_500_*|||can|0
Volvo|8hdvolvo_fls_1|1|18DAF252|68_1_500_*|||can|0
Volvo|8hdvolvo_fls_1|1|1F40F252|68_1_500_*|||can|0
Volvo|8hdvolvo_fls_1|2|18DAF252|68_1_500_*|||can|0
Volvo|8hdvolvo_fls_1|2|1F40F252|68_1_500_*|||can|0
Volvo|8hdvolvo_hmiiom_1|1|18DAF260|68_1_500_*|||can|0
Volvo|8hdvolvo_ic_1|1|18DAF261|68_1_500_*||Приборы|can|0
Volvo|8hdvolvo_lpos_1|1|18DAF251|68_1_500_*|||can|0
Volvo|8hdvolvo_lpos_1|1|1F40F251|68_1_500_*|||can|0
Volvo|8hdvolvo_lpos_1|2|18DAF251|68_1_500_*|||can|0
Volvo|8hdvolvo_lpos_1|2|1F40F251|68_1_500_*|||can|0
Volvo|8hdvolvo_lpos_bus|1|1F40F251|68_1_500_*|||excluded|0
Volvo|8hdvolvo_lpos_bus|2|1F40F251|68_1_500_*|||excluded|0
Volvo|8hdvolvo_rciom_1|1|18DAF222|68_1_500_*|||can|0
Volvo|8hdvolvo_tecu_1|1|18DAF218|68_1_500_*||КПП|can|0
Volvo|8hdvolvo_tecu_dual_1|1|18DAF218|68_1_500_*||КПП|can|0
Volvo|8hdvolvo_vmcu_1|1|18DAF224|68_1_500_*|||can|0
Volvo|8hdvolvomid128_db_d11_1|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|8hdvolvomid128_db_d11_1|2|80|*||MID 128 Двигатель №1|mid|0
Volvo|8hdvolvomid128_db_d13_1|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|8hdvolvomid128_db_d13_1|2|80|*||MID 128 Двигатель №1|mid|0
Volvo|8hdvolvomid128_db_d9_1|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|8hdvolvomid128_db_d9_1|2|80|*||MID 128 Двигатель №1|mid|0
Volvo|9hdvolvo_abs_1|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_acm_1|1|18DAF211|68_1_500_*||Нейтрализация|can|0
Volvo|9hdvolvo_acm_eu6_1|1|18DAF211|68_1_500_*||Нейтрализация|can|0
Volvo|9hdvolvo_acm_eu6_fe_1|1|1F40F211|68_1_500_*|FE|Нейтрализация|can|0
Volvo|9hdvolvo_air_fm7_full_air_4x2|1|96|*|FM7|Подвеска|key|0
Volvo|9hdvolvo_air_fm7_full_air_6x2|1|96|*|FM7|Подвеска|key|0
Volvo|9hdvolvo_air_fm7_full_air_6x4|1|96|*|FM7|Подвеска|key|0
Volvo|9hdvolvo_air_fm7_rear_4x2_tractor|1|96|*|FM7|Подвеска|key|0
Volvo|9hdvolvo_air_fm7_rear_air_4x2_rigid|1|96|*|FM7|Подвеска|key|0
Volvo|9hdvolvo_air_fm7_rear_air_6x2|1|96|*|FM7|Подвеска|key|0
Volvo|9hdvolvo_air_fm7_rear_air_6x4|1|96|*|FM7|Подвеска|key|0
Volvo|9hdvolvo_alarm_1|1|18DAF2C0|68_1_500_*|||can|0""",
"""Volvo|9hdvolvo_audio_1|1|18DAF280|68_1_500_*|||can|0
Volvo|9hdvolvo_bbm_1|1|18DAF2E6|68_1_500_*|||can|0
Volvo|9hdvolvo_cciom_1|1|18DAF220|68_1_500_*|||can|0
Volvo|9hdvolvo_ciom_1|1|18DAF240|68_1_500_*|||can|0
Volvo|9hdvolvo_dacu_1|1|18DAF250|68_1_500_*|||can|0
Volvo|9hdvolvo_dacu_1|1|1F40F250|68_1_500_*|||can|0
Volvo|9hdvolvo_dacu_1|2|18DAF250|68_1_500_*|||can|0
Volvo|9hdvolvo_dacu_1|2|1F40F250|68_1_500_*|||can|0
Volvo|9hdvolvo_ddm_1|1|18DAF2A0|68_1_500_*|||can|0
Volvo|9hdvolvo_ebs_gen2_4x2|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen2_6x2_pusher|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen2_6x2_tag|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen2_6x4|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen2_8x2_pusher|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen2_8x2_tag|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen2_8x4|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen2_8x4_tridem|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_4x2|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_6x2_lop|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_6x2_pusher|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_6x4|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_6x4_23ton_ebs_gen3_6x4_26ton|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_8x2_lop|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_8x2_pusher|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_8x4|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_8x4_23ton_ebs_gen3_8x4_26ton|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_8x4tri|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ebs_gen3_8x4tri_double_modulators|1|88|*||Тормоза|key|0
Volvo|9hdvolvo_ecs2_4x2_full|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_4x2_rear_air_rigid|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_4x2_rear_air_tractor|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_6x2_full_pusher|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_6x2_full_tag_rigid|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_6x2_rear_air_pusher|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_6x2_rear_air_tag_rigid|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_6x4_full|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_6x4_rear_air|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_8x2_rear_air|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_8x4_rear_air|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs2_8x4tri_rear_air|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_4x2_full|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_4x2_full_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_4x2_rear_air_rigid|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_4x2_rear_air_rigid_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_4x2_rear_air_tractor|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_4x2_rear_air_tractor_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_full_pusher|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_full_pusher_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_full_tag_rigid|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_full_tag_rigid_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_full_tag_tractor|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_full_tag_tractor_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_rear_air_pusher|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_rear_air_pusher_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_rear_air_tag_rigid|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_rear_air_tag_rigid_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_rear_air_tag_tractor|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x2_rear_air_tag_tractor_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x4_full|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x4_full_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x4_rear_air|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_6x4_rear_air_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_8x2_rear_air|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_8x2_rear_air_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_8x4_rear_air|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_8x4_rear_air_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_8x4_tridem_full|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_8x4_tridem_rear_air|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_ecs3_8x4_tridem_rear_air_ind|1|96|*||Подвеска|key|0
Volvo|9hdvolvo_fciom_1|1|18DAF221|68_1_500_*|||can|0
Volvo|9hdvolvo_fe_full_air|1|96|*|FE|Подвеска|key|0
Volvo|9hdvolvo_fe_full_air_crossover|1|96|*|FE|Подвеска|key|0
Volvo|9hdvolvo_fe_full_bogie_air|1|96|*|FE|Подвеска|key|0
Volvo|9hdvolvo_fe_full_bogie_air_crossover|1|96|*|FE|Подвеска|key|0
Volvo|9hdvolvo_fe_rear_air_1sensor|1|96|*|FE|Подвеска|key|0
Volvo|9hdvolvo_fe_rear_air_1sensor_crossover|1|96|*|FE|Подвеска|key|0
Volvo|9hdvolvo_fe_rear_air_2sensor|1|96|*|FE|Подвеска|key|0
Volvo|9hdvolvo_fe_rear_air_2sensor_crossover|1|96|*|FE|Подвеска|key|0
Volvo|9hdvolvo_fe_rear_bogie_air|1|96|*|FE|Подвеска|key|0
Volvo|9hdvolvo_fe_rear_bogie_air_crossover|1|96|*|FE|Подвеска|key|0""",
"""Volvo|9hdvolvo_fl_full_air|1|96|*|FL|Подвеска|key|0
Volvo|9hdvolvo_fl_rear_air_1sensor|1|96|*|FL|Подвеска|key|0
Volvo|9hdvolvo_fl_rear_air_2sensor|1|96|*|FL|Подвеска|key|0
Volvo|9hdvolvo_geartronic_vt2014b|1|82|*|||key|0
Volvo|9hdvolvo_inst_98_1|1|AB|*||Приборы|key|0
Volvo|9hdvolvo_inst_high_1|1|8C|*||Приборы|key|0
Volvo|9hdvolvo_inst_high_fh_v37_05|1|8C|*|FH|Приборы|key|0
Volvo|9hdvolvo_instrument_fefl3|1|8C|*||Приборы|key|0
Volvo|9hdvolvo_instrument_fl_fe_1|1|8C|*|FL/FE|Приборы|key|0
Volvo|9hdvolvo_instrument_fl_fe_2|1|8C|*|FL/FE|Приборы|key|0
Volvo|9hdvolvo_instrument_fl_fe_3|1|8C|*|FL/FE|Приборы|key|0
Volvo|9hdvolvo_instrument_fl_fe_4|1|8C|*|FL/FE|Приборы|key|0
Volvo|9hdvolvo_ishift_at2412c|1|82|*||КПП|key|0
Volvo|9hdvolvo_ishift_obd2_1|1|82|*||КПП|key|0
Volvo|9hdvolvo_ishift_obd2_2|1|82|*||КПП|key|0
Volvo|9hdvolvo_ishift_vt2412b|1|82|*||КПП|key|0
Volvo|9hdvolvo_lecm_1|1|18DAF2A2|68_1_500_*|||can|0
Volvo|9hdvolvo_mid128_dtc_egr|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|9hdvolvo_mid136_4x2_high|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid136_4x2_high_crossover|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid136_4x2_med|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid136_4x2_med_crossover|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid136_4x2_std|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid136_4x2_std_crossover|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid136_6x2_4_med|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid136_6x2_4_med_crossover|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid136_6x4_std|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid136_6x4_std_crossover|1|88|*||MID 136 Тормоза тягача|mid|0
Volvo|9hdvolvo_mid184_fl_fe_1|1|B8|*|FL/FE|MID 184 RAS · задняя ось|mid|0
Volvo|9hdvolvo_mid185_airdrier_fl_fe|1|B9|*|FL/FE|MID 185|mid|0
Volvo|9hdvolvo_mid247_1|1|F7|*||MID 247 Тормоза прицепа 5|mid|0
Volvo|9hdvolvo_pdm_1|1|18DAF2A1|68_1_500_*|||can|0
Volvo|9hdvolvo_sem_1|1|18DAF282|68_1_500_*|||can|0
Volvo|9hdvolvo_sid_1|1|18DAF262|68_1_500_*|||can|0
Volvo|9hdvolvo_srs_1|1|18DAF253|68_1_500_*||SRS|can|0
Volvo|9hdvolvo_tacho_1|1|18DAF2EE|68_1_500_*||Тахограф|can|0
Volvo|9hdvolvo_tgw_1|1|18DAF241|68_1_500_*|||can|0
Volvo|9hdvolvo_tpm_1|1|18DAF225|68_1_500_*||Давление в шинах|can|0
Volvo|9hdvolvo_vs_1|1|18DAF263|68_1_500_*|||can|0
Volvo|9hdvolvo_wrg_1|1|18DAF226|68_1_500_*|||can|0
Volvo|9hdvolvomid128_db_d12_c|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|9hdvolvomid128_db_d12_d|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|9hdvolvomid128_db_d7c_1|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|9hdvolvomid128_db_d7e_obd_1|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|9hdvolvomid128_db_d7f_obd_1|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|9hdvolvomid128_nr2|1|80|*||MID 128 Двигатель №1|mid|0
Volvo|9hdvolvomid130_pid|1|82|*||MID 130 Коробка передач|mid|0
Volvo|9hdvolvomid141_pid|1|8D|*||MID 141 Шлюз TGW|mid|0
Volvo|9hdvolvomid142_pid|1|8E|*||MID 142 Volvo Link|mid|0
Volvo|9hdvolvomid144_fe_fl|1|90|*|FE/FL|MID 144 VECU|mid|0
Volvo|9hdvolvomid144_nr2|1|90|*||MID 144 VECU|mid|0
Volvo|9hdvolvomid146_pid|1|92|*||MID 146 Климат|mid|0
Volvo|9hdvolvomid150_pid|1|96|*||MID 150 ECS · подвеска|mid|0
Volvo|9hdvolvomid163_fe_fl|1|A3|*|FE/FL|MID 163 Иммобилайзер|mid|0
Volvo|9hdvolvomid163_pid|1|A3|*||MID 163 Иммобилайзер|mid|0
Volvo|9hdvolvomid166_pid|1|A6|*||MID 166 TPM · шины|mid|0
Volvo|9hdvolvomid179_fe_fl|1|B3|*|FE/FL|MID 179 Шлюз FMS|mid|0
Volvo|9hdvolvomid179_pid|1|B3|*||MID 179 Шлюз FMS|mid|0
Volvo|9hdvolvomid184_pid|1|B8|*||MID 184 RAS · задняя ось|mid|0
Volvo|9hdvolvomid203_pid|1|CB|*||MID 203 TTU · телематика|mid|0
Volvo|9hdvolvomid214_fe_fl|1|D6|*|FE/FL|MID 214 Охранная система|mid|0
Volvo|9hdvolvomid214_pid|1|D6|*||MID 214 Охранная система|mid|0
Volvo|9hdvolvomid216_fe_fl|1|D8|*|FE/FL|MID 216 LCM · освещение|mid|0
Volvo|9hdvolvomid216_pid|1|D8|*||MID 216 LCM · освещение|mid|0
Volvo|9hdvolvomid219_pid|1|DB|*||MID 219 Радар ACC|mid|0
Volvo|9hdvolvomid220_fe_fl|1|DC|*|FE/FL|MID 220 Тахограф|mid|0
Volvo|9hdvolvomid220_pid|1|DC|*||MID 220 Тахограф|mid|0
Volvo|9hdvolvomid222_pid|1|DE|*||MID 222 Ретардер|mid|0
Volvo|9hdvolvomid223_obd_1|1|DF|*||MID 223 GSECU|mid|0
Volvo|9hdvolvomid223_pid|1|DF|*||MID 223 GSECU|mid|0
Volvo|9hdvolvomid231_pid|1|E7|*||MID 231 Телефон|mid|0
Volvo|9hdvolvomid232_pid|1|E8|*||MID 232 SRS|mid|0
Volvo|9hdvolvomid233_fefl|1|E9|*||MID 233|mid|0
Volvo|9hdvolvomid233_fh|1|E9|*|FH|MID 233|mid|0
Volvo|9hdvolvomid233_fm_9|1|E9|*|FM|MID 233|mid|0
Volvo|9hdvolvomid249_fe_fl|1|F9|*|FE/FL|MID 249 BBM · кузов|mid|0
Volvo|9hdvolvomid249_pid|1|F9|*||MID 249 BBM · кузов|mid|0
Volvo|9hdvolvomid250_pid|1|FA|*||MID 250|mid|0
ZF|8hdzf_astronic2_man|1|18|3A_1C_0A_C8_05_01_D9_30||КПП|key|0
ZF|9hdzf_astronic2_man|1|18|3A_1C_0A_C8_05_01_D9_30||КПП|key|0""",
)
internal val miniObservedOpenings = listOf(
    "",
    "*66A_1_250_18DA27FA_18DAFA27_000_0",
    "*66A_1_500_18DA00FA_18DAFA00_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400",
    "*66A_1_250_18DA1EFA_18DAFA1E_000_0",
    "*66A_1_250_18DAF3FA_18DAFAF3_000_0",
    "*66A_1_250_18DAF0FA_18DAFAF0_000_0",
    "*66A_1_250_18DA44FA_18DAFA44_000_0",
    "*66A_1_250_18DA28FA_18DAFA28_000_0",
    "*66A_1_250_18DA45FA_18DAFA45_000_0",
    "*66A_1_250_18DA30FA_18DAFA30_000_0",
    "*66A_1_250_18DA2CFA_18DAFA2C_000_0",
    "*66A_1_250_18DA04FA_18DAFA04_000_0",
    "*66A_1_250_18DA21FA_18DAFA21_000_0",
    "*66A_1_250_18DAE6FA_18DAFAE6_000_0",
    "*66A_1_250_18DA2EFA_18DAFA2E_000_0",
    "*66A_1_250_18DA19FA_18DAFA19_000_0",
    "*66A_1_500_1CDA27FA_1CDAFA27_000_18DBFFFA_02_3E_80_FF_FF_FF_FF_FF_400",
    "*66A_1_250_18DA64FA_18DAFA64_000_0",
    "*66A_1_250_18DA2AFA_18DAFA2A_000_0",
    "*66A_1_250_18DAE8FA_18DAFAE8_000_0",
    "*66A_1_250_18DA03FA_18DAFA03_000_0",
    "*66A_1_250_18DA10FA_18DAFA10_000_0",
    "*66A_1_250_18DADCFA_18DAFADC_000_0",
    "*66A_1_250_18DA17FA_18DAFA17_000_0",
    "*66A_1_250_18DA1DFA_18DAFA1D_000_0",
    "*66A_1_250_18DA01FA_18DAFA01_000_0",
    "*66A_1_250_18DAFBFA_18DAFAFB_000_0",
    "*66A_1_250_18DA2FFA_18DAFA2F_000_0",
    "*668_1_500_18DA10F2_18DAF210_000_18DA10F2_02_3E_00_00_00_00_00_00_050_22_F1_91#",
    "*668_1_500_18DA28F2_18DAF228_000_18DA28F2_02_3E_00_00_00_00_00_00_050_22_F1_91#"
)
