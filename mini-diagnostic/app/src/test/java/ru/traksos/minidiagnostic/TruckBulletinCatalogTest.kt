package ru.traksos.minidiagnostic
import org.junit.Assert.*
import org.junit.Test
class TruckBulletinCatalogTest {
    @Test fun detroitGhg17BulletinPairsKeepOriginalFmi() {
        val c=TruckBulletinCatalog
        val f=BulletinFamily.DETROIT_MCM_GHG17
        assertEquals(10,c.entries.count{it.family==f})
        assertNotNull(c.lookup(f,"SPN 521018 FMI 0"))
        assertNotNull(c.lookup(f,"SPN 110 FMI 9"))
        assertNotNull(c.lookup(f,"SPN 1637 FMI 2"))
        assertNotNull(c.lookup(f,"SPN 110 FMI 0"))
        assertNotNull(c.lookup(f,"SPN 3563 FMI 16"))
        assertNotNull(c.lookup(f,"SPN 5928 FMI 3"))
        assertNotNull(c.lookup(f,"SPN 5928 FMI 4"))
        assertNotNull(c.lookup(f,"SPN 5928 FMI 5"))
        assertNotNull(c.lookup(f,"SPN 5928 FMI 14"))
        assertTrue(c.lookup(f,"SPN 5928 FMI 4")!!.description.contains("противоречит"))
        assertNull(c.lookup(f,"SPN 5928 FMI 6"))
        assertNull(c.lookup(BulletinFamily.DETROIT_CPC_GHG17,"SPN 5928 FMI 5"))
    }

    @Test fun entriesUniqueAndSourced() {
        val rows=TruckBulletinCatalog.entries
        assertEquals(12316,rows.size) // Preserve 12298 prior keys; add 18 separate source-scoped commercial bulletin keys.
        assertEquals(rows.size,rows.map { it.family to it.code }.distinct().size)
        val shacmanNewFamilies=setOf(BulletinFamily.SHACMAN_BCM_NBR_REFERENCE,BulletinFamily.SHACMAN_DCM_NBR_REFERENCE,BulletinFamily.SHACMAN_TPMS_NBR_REFERENCE,BulletinFamily.SHACMAN_ADAS_NBR_REFERENCE,BulletinFamily.WEICHAI_WISE11_NBR_REFERENCE,BulletinFamily.WEICHAI_WISE11_BOSCH_NBR_REFERENCE,BulletinFamily.WEICHAI_OH6_NBR_REFERENCE,BulletinFamily.SHACMAN_EVM_NBR_REFERENCE,BulletinFamily.SHACMAN_PEPS_NBR_REFERENCE,BulletinFamily.SHACMAN_CHASSIS_NBR_REFERENCE,BulletinFamily.SHACMAN_LKA_NBR_REFERENCE,BulletinFamily.SHACMAN_MMI_NBR_REFERENCE,BulletinFamily.SHACMAN_DCDC_NBR_REFERENCE,BulletinFamily.SHACMAN_EMBEDDED_NBR_REFERENCE,BulletinFamily.SHACMAN_BMS_NBR_REFERENCE,BulletinFamily.SHACMAN_BATTERY_COOLING_NBR_REFERENCE,BulletinFamily.SHACMAN_MOTOR_CONTROLLER_NBR_REFERENCE,BulletinFamily.SHACMAN_TEL_NBR_REFERENCE,BulletinFamily.SHACMAN_STEERING_NBR_REFERENCE,BulletinFamily.SHACMAN_MISC_NBR_REFERENCE)
        assertTrue(rows.filter{it.family in shacmanNewFamilies}.all{it.source.startsWith("https://nbru.ru/diagnostika/sistemy/")})
        val ivecoNewFamilies=setOf(BulletinFamily.IVECO_LA_MET_ET_TN_440_24,BulletinFamily.IVECO_LA_CLC_ET_TN_440_24,BulletinFamily.IVECO_LA_EST42_ET_TN_440_24,BulletinFamily.IVECO_LA_IBC2_ET_TN_440_24,BulletinFamily.IVECO_LA_IBC3_ET_TN_440_24,BulletinFamily.IVECO_LA_WABCO_D_ET_TN_440_24,BulletinFamily.IVECO_LA_DCU15_V74_ET_TN_440_24,BulletinFamily.IVECO_LA_EDC7UC31_ET_TN_440_24,BulletinFamily.IVECO_EUROCARGO_TECTOR_EDC7_SW33_1,BulletinFamily.IVECO_STRALIS_2008_MS62_P142V63)
        val ivecoNewRows=rows.filter{it.family in ivecoNewFamilies}
        assertEquals(995,ivecoNewRows.size)
        assertTrue(ivecoNewRows.all{it.source.startsWith("https://") && it.description.isNotBlank()})
        val scaniaNewFamilies=setOf(BulletinFamily.SCANIA_EMS_PDE_R6,BulletinFamily.SCANIA_EMS_NOX_INFO_R6,BulletinFamily.SCANIA_EMS_RAIL_REF,BulletinFamily.SCANIA_EMS_SUPPLY_REF,BulletinFamily.SCANIA_EMS_2098_AIR_REF,BulletinFamily.SCANIA_EMS_2089_AIR_REF,BulletinFamily.SCANIA_SMS_6_REF,BulletinFamily.SCANIA_SMS_3_REF,BulletinFamily.SCANIA_ICL_LEGACY_REF,BulletinFamily.SCANIA_OPTICRUISE_1995,BulletinFamily.SCANIA_RET_4_BLINK,BulletinFamily.SCANIA_GMS_1548413,BulletinFamily.SCANIA_RET_1548413,BulletinFamily.SCANIA_GMS_ALLISON_REF,BulletinFamily.SCANIA_EBS2_BLINK,BulletinFamily.SCANIA_BMS_2065508,BulletinFamily.SCANIA_CCS_ACC_R11,BulletinFamily.SCANIA_AHS_CTS_R11,BulletinFamily.SCANIA_AHS_ATA_R12,BulletinFamily.SCANIA_ICL2_R12,BulletinFamily.SCANIA_BWS_R13,BulletinFamily.SCANIA_VIS_CUV_R13,BulletinFamily.SCANIA_APS_LEGACY,BulletinFamily.SCANIA_EEC3_LEGACY,BulletinFamily.SCANIA_COO_LEGACY)
        val scaniaNewRows=rows.filter{it.family in scaniaNewFamilies}
        assertEquals(655,scaniaNewRows.size)
        assertTrue(scaniaNewRows.all{it.source.startsWith("https://") && it.description.isNotBlank()})
        val volvoNewFamilies=setOf(BulletinFamily.VOLVO_D16A_EDC_SAMPLE,BulletinFamily.VOLVO_FH16_2010_OPUS_ENGINE,BulletinFamily.VOLVO_FH16_2010_OPUS_INSTRUMENT,BulletinFamily.VOLVO_FH16_2010_OPUS_TRANSMISSION,BulletinFamily.VOLVO_FH16_2010_OPUS_LIGHTING,BulletinFamily.VOLVO_FH16_2010_OPUS_VECU,BulletinFamily.VOLVO_VECTRO2_COMMON,BulletinFamily.VOLVO_VECTRO2_D7C,BulletinFamily.VOLVO_VECTRO2_D12BC,BulletinFamily.VOLVO_VECTRO2_D7C_D12C,BulletinFamily.VOLVO_VECTRO2_D12B,BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,BulletinFamily.VOLVO_TD_EDC_SECONDARY,BulletinFamily.VOLVO_TD122FS_EDC_SECONDARY,BulletinFamily.VOLVO_FL6_D6B_FST23104,BulletinFamily.VOLVO_D6B_FUEL_SECONDARY,BulletinFamily.VOLVO_D6B_D7C_D10B_D12C_FUEL_SECONDARY,BulletinFamily.VOLVO_CR_K40914241_NA,BulletinFamily.VOLVO_CR_FILTER_K01029637_NA,BulletinFamily.VOLVO_ECM_FSB284064_NA,BulletinFamily.VOLVO_ACM_FSB284064_NA,BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,BulletinFamily.VOLVO_ISHIFT_AMTF_CAL_2022,BulletinFamily.VOLVO_ISHIFT_AMTDF_X1_2021,BulletinFamily.VOLVO_ISHIFT_TECU_HARNESS_2022,BulletinFamily.VOLVO_ISHIFT_CCA_2021,BulletinFamily.VOLVO_ISHIFT_CLUTCH_PROTECTION_2021,BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,BulletinFamily.VOLVO_ISHIFT_430_13_01_NA,BulletinFamily.VOLVO_ACM_RD21001,BulletinFamily.VOLVO_FUEL_RD19026,BulletinFamily.VOLVO_RAIL_FSB284070,BulletinFamily.VOLVO_ACM_PCODE_SECONDARY,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_EMS,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_CIOM,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_TGW,BulletinFamily.VOLVO_MID146_GROUP87_NA,BulletinFamily.VOLVO_MID185_APM_SECONDARY,BulletinFamily.VOLVO_MID163_IMMO_SECONDARY,BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,BulletinFamily.VOLVO_MID249_BBM_SECONDARY,BulletinFamily.VOLVO_MID140_GROUP28_NA,BulletinFamily.VOLVO_MID144_FH_SECONDARY,BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,BulletinFamily.VOLVO_ECS_MID150_SECONDARY,BulletinFamily.VOLVO_LCM_23078912_NA,BulletinFamily.VOLVO_VHD_LCM_2021_NA,BulletinFamily.VOLVO_MID136_WHEEL_ACU,BulletinFamily.VOLVO_MID136_ABS_ACU,BulletinFamily.VOLVO_MID136_EBS_ACU,BulletinFamily.VOLVO_EECU_284_102_08,BulletinFamily.VOLVO_EECU_D9A_D12D_D16C,BulletinFamily.VOLVO_EGR_RD20008,BulletinFamily.VOLVO_DEF_RD21038,BulletinFamily.VOLVO_EGT_RD17026,BulletinFamily.VOLVO_EPRV_RD24041)
        val volvoSecondaryFamilies=setOf(BulletinFamily.VOLVO_D16A_EDC_SAMPLE,BulletinFamily.VOLVO_FH16_2010_OPUS_ENGINE,BulletinFamily.VOLVO_FH16_2010_OPUS_INSTRUMENT,BulletinFamily.VOLVO_FH16_2010_OPUS_TRANSMISSION,BulletinFamily.VOLVO_FH16_2010_OPUS_LIGHTING,BulletinFamily.VOLVO_FH16_2010_OPUS_VECU,BulletinFamily.VOLVO_VECTRO2_COMMON,BulletinFamily.VOLVO_VECTRO2_D7C,BulletinFamily.VOLVO_VECTRO2_D12BC,BulletinFamily.VOLVO_VECTRO2_D7C_D12C,BulletinFamily.VOLVO_VECTRO2_D12B,BulletinFamily.VOLVO_D12A_BLINK_SECONDARY,BulletinFamily.VOLVO_TD_EDC_SECONDARY,BulletinFamily.VOLVO_TD122FS_EDC_SECONDARY,BulletinFamily.VOLVO_FL6_D6B_FST23104,BulletinFamily.VOLVO_D6B_FUEL_SECONDARY,BulletinFamily.VOLVO_D6B_D7C_D10B_D12C_FUEL_SECONDARY,BulletinFamily.VOLVO_EMS_SECONDARY_FUEL_SENSORS,BulletinFamily.VOLVO_ISHIFT_IMPACT_2025_SECONDARY,BulletinFamily.VOLVO_ISHIFT_430_13_01_NA,BulletinFamily.VOLVO_ACM_PCODE_SECONDARY,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_EMS,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_VMCU,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_CIOM,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_RCIOM,BulletinFamily.VOLVO_FH4_2014_AUTOCOM_TGW,BulletinFamily.VOLVO_MID146_GROUP87_NA,BulletinFamily.VOLVO_MID185_APM_SECONDARY,BulletinFamily.VOLVO_MID163_IMMO_SECONDARY,BulletinFamily.VOLVO_MID220_TACHO_SECONDARY,BulletinFamily.VOLVO_MID249_BBM_SECONDARY,BulletinFamily.VOLVO_MID140_GROUP28_NA,BulletinFamily.VOLVO_MID144_FH_SECONDARY,BulletinFamily.VOLVO_MID216_LAMPS_SECONDARY,BulletinFamily.VOLVO_MID222_RETARDER_SECONDARY,BulletinFamily.VOLVO_ECS_MID150_SECONDARY,BulletinFamily.VOLVO_MID136_WHEEL_ACU,BulletinFamily.VOLVO_MID136_ABS_ACU,BulletinFamily.VOLVO_MID136_EBS_ACU,BulletinFamily.VOLVO_EECU_284_102_08,BulletinFamily.VOLVO_EECU_D9A_D12D_D16C)
        val volvoNewRows=rows.filter{it.family in volvoNewFamilies}
        assertEquals(1757,volvoNewRows.size)
        assertTrue(volvoNewRows.all{it.source.startsWith("https://") && it.description.isNotBlank()})
        assertTrue(rows.filter { it.family !in ivecoNewFamilies && it.family !in scaniaNewFamilies && it.family !in volvoSecondaryFamilies && it.family !in shacmanNewFamilies && !it.family.name.startsWith("DAF_XF105_AUTOCOM_") && it.family!=BulletinFamily.VOLVO_ISHIFT_2009_NA && it.family!=BulletinFamily.VOLVO_SELECTOR_2009_NA && it.family!=BulletinFamily.VOLVO_VECU_2007_NA && it.family!=BulletinFamily.WABCO_EAP_MM1696 && it.family!=BulletinFamily.WABCO_ONGUARD_MM1306 && it.family!=BulletinFamily.SCANIA_EMS_S6 && it.family!=BulletinFamily.KAMAZ_EDC7_BLINK && it.family!=BulletinFamily.WEICHAI_EDC17 && it.family!=BulletinFamily.WEICHAI_WISE15C && it.family!=BulletinFamily.SINOTRUK_MC_CHINA_VI && it.family!=BulletinFamily.EATON_FULLER_ADVANTAGE && it.family!=BulletinFamily.EATON_ULTRASHIFT_PLUS && it.family!=BulletinFamily.YAMZ_EDC7_NO_OBD && it.family!=BulletinFamily.YAMZ_EDC17_CAN && it.family!=BulletinFamily.WABCO_ABS_C_TP94157_NA && it.family!=BulletinFamily.MB_PLD_SKN_1996 && it.family!=BulletinFamily.MB_GSII_TEACH_930_934 && it.family!=BulletinFamily.MB_BS_ATEGO2_REFERENCE && !it.family.name.startsWith("MB_LEGACY_") && !it.family.name.startsWith("MB_MP4_") && !it.family.name.startsWith("MB_WIS_") && it.family!=BulletinFamily.ALLISON_3000_4000_GEN5_6 && it.family!=BulletinFamily.DAF_AS_TRONIC_DAVIE_XD && it.family!=BulletinFamily.DAF_ZF_INTARDER_EST42 && it.family!=BulletinFamily.MAN_STONERIDGE_BASELINE_HIGHLINE && it.family!=BulletinFamily.DAF_EBS2_DAVIE_XD && it.family!=BulletinFamily.MAN_ZBR_SOURCE_TYPE && it.family!=BulletinFamily.DAF_DMCI_P_REFERENCE && it.family!=BulletinFamily.MAN_EDC7_SPN_PARTIAL && it.family!=BulletinFamily.MAN_EDC7_INJECTOR_PAIRS && it.family!=BulletinFamily.MAN_FFR_DISPLAY_TYPE && it.family!=BulletinFamily.IVECO_EDC_BLINK_MS62_REFERENCE && it.family!=BulletinFamily.RENAULT_PREMIUM_DXI11_2009_ENGINE_OBS && it.family!=BulletinFamily.RENAULT_PREMIUM_2009_EBS_BASIC_OBS && it.family!=BulletinFamily.RENAULT_PREMIUM_2009_AIR_DRYER_OBS && it.family!=BulletinFamily.DONGFENG_D310_CUMMINS_CHINA_IV && it.family!=BulletinFamily.WEICHAI_WISE10_EXTENDED && it.family!=BulletinFamily.WEICHAI_WISE13A_EXTENDED && it.family!=BulletinFamily.FAST_AMT_EXTENDED && it.family!=BulletinFamily.YUCHAI_CE108_REFERENCE && it.family!=BulletinFamily.YUCHAI_DELPHI_REFERENCE && it.family!=BulletinFamily.YUCHAI_ECI_REFERENCE && it.family!=BulletinFamily.SHACMAN_ECAS_NBR_REFERENCE && it.family!=BulletinFamily.SHACMAN_ABS_NBR_REFERENCE && it.family!=BulletinFamily.SHACMAN_EBS_NBR_REFERENCE && it.family!=BulletinFamily.SHACMAN_GATEWAY_NBR_REFERENCE && it.family!=BulletinFamily.SHACMAN_IC_NBR_REFERENCE && it.family!=BulletinFamily.SHACMAN_VCU_NBR_REFERENCE && it.family!=BulletinFamily.SHACMAN_BRAKE_BOOSTER_NBR_REFERENCE && it.family!=BulletinFamily.SHACMAN_DMS_NBR_REFERENCE && it.family!=BulletinFamily.ISUZU_N_4HK1_DENSO_2011 && it.family!=BulletinFamily.HINO_DENSO_2004_2007 && it.family!=BulletinFamily.HINO_DENSO_2010 && it.family!=BulletinFamily.FUSO_4M50_TWDE0926 && it.family!=BulletinFamily.FUSO_4P10_2011_DISPLAY && it.family!=BulletinFamily.COMMERCIAL_ISUZU_4HK1_MEX_2020 }.all { it.source.startsWith("https://static.nhtsa.gov/") })
        val mexico=rows.filter{it.family==BulletinFamily.COMMERCIAL_ISUZU_4HK1_MEX_2020}
        assertEquals(8,mexico.size)
        assertTrue(mexico.all{it.source.startsWith("https://www.isuzumex.com.mx/socioComercial/") && it.source.contains("4HK1%29-Troubleshooting.pdf#page=")})
        assertTrue(rows.filter{it.family==BulletinFamily.ISUZU_N_4HK1_DENSO_2011}.all{it.source=="https://www.service-engine.com.ua/webroot/pdf/ISUZU%20N-Series%204HK1%20Engine.pdf"})
        assertTrue(rows.filter{it.family in setOf(BulletinFamily.HINO_DENSO_2004_2007,BulletinFamily.HINO_DENSO_2010)}.all{it.source=="https://www.service-engine.com.ua/webroot/pdf/HINO%20J05D%20J08E%20Engine.pdf"})
        assertTrue(rows.filter{it.family==BulletinFamily.FUSO_4M50_TWDE0926}.all{it.source=="https://www.scribd.com/document/932564459/FUSO-4M50"})
        assertTrue(rows.filter{it.family==BulletinFamily.FUSO_4P10_2011_DISPLAY}.all{it.source=="https://www.scribd.com/document/932565911/FUSO-4P10"})
        assertEquals(146,rows.count { it.family==BulletinFamily.SCANIA_EMS_S6 })
    }
    @Test fun scaniaR13BodyAndLightingScope() {
        val c=TruckBulletinCatalog
        val b=BulletinFamily.SCANIA_BWS_R13
        val v=BulletinFamily.SCANIA_VIS_CUV_R13
        assertEquals(26,c.entries.count{it.family==b})
        assertEquals(56,c.entries.count{it.family==v})
        assertEquals(89,ScaniaR13Reference.entries.size)
        assertNull(c.lookup(v,"BWS 1"))
        assertNull(c.lookup(v,"VIS/CUV 38"))
        assertNull(c.lookup(b,"BWS 65417"))
        assertEquals(1,ScaniaWorkshopScope.candidates("BWS 2","1438441").size)
        assertTrue(ScaniaWorkshopScope.candidates("BWS 2","1482564").isEmpty())
        assertEquals(1,ScaniaWorkshopScope.candidates("VIS/CUV 1","1482564").size)
        assertNotNull(c.lookup(BulletinFamily.SCANIA_COO_LEGACY,"COO 49"))
    }
    @Test fun scaniaR12HeaterAndClusterScope() {
        val c=TruckBulletinCatalog
        val a=BulletinFamily.SCANIA_AHS_ATA_R12
        val i=BulletinFamily.SCANIA_ICL2_R12
        assertEquals(34,c.entries.count{it.family==a})
        assertEquals(22,c.entries.count{it.family==i})
        assertNull(c.lookup(a,"AHS/CTS 120"))
        assertNull(c.lookup(a,"AHS/ATA 119"))
        assertNull(c.lookup(i,"ICL 100"))
        assertNull(c.lookup(BulletinFamily.SCANIA_ICL_LEGACY_REF,"ICL 770"))
        assertEquals(1,ScaniaWorkshopScope.candidates("AHS/ATA 120","1444640").size)
        assertTrue(ScaniaWorkshopScope.candidates("AHS/ATA 120","1540419").isEmpty())
        assertEquals(1,ScaniaWorkshopScope.candidates("ICL 770","1887264").size)
    }
    @Test fun scaniaR11ClimateAndCtsStaySeparate() {
        val c=TruckBulletinCatalog
        val a=BulletinFamily.SCANIA_CCS_ACC_R11
        val h=BulletinFamily.SCANIA_AHS_CTS_R11
        assertEquals(23,c.entries.count{it.family==a})
        assertEquals(22,c.entries.count{it.family==h})
        assertNull(c.lookup(a,"CCS/ACC 15"))
        assertNull(c.lookup(a,"CCS/ACC 17"))
        assertNull(c.lookup(h,"AHS/CTS 23"))
        assertNull(c.lookup(a,"AHS/CTS 1"))
        assertNull(c.lookup(h,"1"))
        assertEquals(1,ScaniaWorkshopScope.candidates("CCS/ACC 19","1722700").size)
        assertTrue(ScaniaWorkshopScope.candidates("CCS/ACC 19","1540419").isEmpty())
        assertNotNull(c.lookup(BulletinFamily.SCANIA_APS_LEGACY,"APS 50"))
    }
    @Test fun scaniaR10BmsAndApsStayScoped() {
        val c=TruckBulletinCatalog
        val b=BulletinFamily.SCANIA_BMS_2065508
        assertEquals(56,c.entries.count{it.family==b})
        assertEquals(62,ScaniaR10Reference.entries.size)
        assertTrue(c.lookup(b,"BMS 17")!!.description.contains("переднее левое"))
        assertTrue(c.lookup(b,"BMS 65")!!.description.contains("заднее правое"))
        assertTrue(c.lookup(b,"BMS 81")!!.description.contains("третьего моста"))
        assertNull(c.lookup(b,"BMS 89"))
        assertNull(c.lookup(b,"17"))
        assertNull(c.lookup(b,"3/2"))
        assertNotNull(c.lookup(BulletinFamily.SCANIA_APS_LEGACY,"APS 357"))
        assertEquals("manufacturer_display_code",TruckReferenceExport.bulletinFormat(b))
        assertEquals(TruckSystem.BRAKES,MiniModelWorkshopIndex.systemFor("bulletin:SCANIA_BMS_2065508"))
        assertEquals(1,ScaniaWorkshopScope.candidates("BMS 17","2065508").size)
        assertTrue(ScaniaWorkshopScope.candidates("BMS 17","2098547").isEmpty())
    }
    @Test fun scaniaR6FuelAndEmissionsStayScoped() {
        val c=TruckBulletinCatalog
        assertEquals(75,ScaniaR6Reference.entries.size)
        assertTrue(c.lookup(BulletinFamily.SCANIA_EMS_PDE_R6,"EMS 50178")!!.description.contains("0,4–0,6 Ом"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_RAIL_REF,"EMS 50178"))
        assertNotNull(c.lookup(BulletinFamily.SCANIA_EMS_RAIL_REF,"EMS 520"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_RAIL_REF,"EMS 521"))
        assertTrue(c.lookup(BulletinFamily.SCANIA_EMS_SUPPLY_REF,"EMS 535")!!.description.contains("104 °C"))
        assertTrue(c.lookup(BulletinFamily.SCANIA_EMS_NOX_INFO_R6,"EMS 11182")!!.description.contains("не стирается",ignoreCase=true))
        assertNotNull(c.lookup(BulletinFamily.SCANIA_EEC3_LEGACY,"EEC 8727"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EEC3_LEGACY,"8727"))
        assertEquals(TruckSystem.AFTERTREATMENT,MiniModelWorkshopIndex.systemFor("bulletin:SCANIA_EMS_NOX_INFO_R6"))
    }
    @Test fun scaniaR5ScopeAndSensorValues() {
        val c=TruckBulletinCatalog
        assertEquals(42,c.entries.count{it.family==BulletinFamily.SCANIA_EMS_RAIL_REF})
        assertEquals(14,c.entries.count{it.family==BulletinFamily.SCANIA_EMS_SUPPLY_REF})
        assertEquals(4,c.entries.count{it.family==BulletinFamily.SCANIA_EMS_2098_AIR_REF})
        assertEquals(4,c.entries.count{it.family==BulletinFamily.SCANIA_EMS_2089_AIR_REF})
        assertEquals(33,c.entries.count{it.family==BulletinFamily.SCANIA_SMS_6_REF})
        assertEquals(3,c.entries.count{it.family==BulletinFamily.SCANIA_SMS_3_REF})
        assertEquals(16,c.entries.count{it.family==BulletinFamily.SCANIA_ICL_LEGACY_REF})
        assertTrue(c.lookup(BulletinFamily.SCANIA_EMS_RAIL_REF,"EMS 135")!!.description.contains("рампе"))
        assertTrue(c.lookup(BulletinFamily.SCANIA_EMS_SUPPLY_REF,"EMS 135")!!.description.contains("7 с"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_SUPPLY_REF,"EMS 148"))
        assertTrue(c.lookup(BulletinFamily.SCANIA_EMS_RAIL_REF,"EMS 151")!!.description.contains("2,5 кОм"))
        assertNull(c.lookup(BulletinFamily.SCANIA_SMS_6_REF,"SMS 35"))
        assertNotNull(c.lookup(BulletinFamily.SCANIA_SMS_3_REF,"SMS 35"))
        assertTrue(c.lookup(BulletinFamily.SCANIA_SMS_6_REF,"SMS 261")!!.description.contains("не нормой"))
        assertNull(c.lookup(BulletinFamily.SCANIA_SMS_6_REF,"261"))
        assertEquals(TruckSystem.SUSPENSION,MiniModelWorkshopIndex.systemFor("bulletin:SCANIA_SMS_6_REF"))
        assertEquals(TruckSystem.INSTRUMENTS,MiniModelWorkshopIndex.systemFor("bulletin:SCANIA_ICL_LEGACY_REF"))
    }
    @Test fun scaniaR4FormatsAndElectricalScope() {
        val c=TruckBulletinCatalog
        assertEquals(64,c.entries.count{it.family==BulletinFamily.SCANIA_OPTICRUISE_1995})
        assertEquals(17,c.entries.count{it.family==BulletinFamily.SCANIA_RET_4_BLINK})
        assertEquals(9,c.entries.count{it.family==BulletinFamily.SCANIA_GMS_1548413})
        assertEquals(10,c.entries.count{it.family==BulletinFamily.SCANIA_RET_1548413})
        assertEquals(6,c.entries.count{it.family==BulletinFamily.SCANIA_GMS_ALLISON_REF})
        assertTrue(c.lookup(BulletinFamily.SCANIA_OPTICRUISE_1995,"E004")!!.description.contains("24 В"))
        assertNull(c.lookup(BulletinFamily.SCANIA_OPTICRUISE_1995,"4"))
        assertTrue(c.lookup(BulletinFamily.SCANIA_RET_4_BLINK,"47")!!.description.contains("0,25–4,75 В"))
        assertNull(c.lookup(BulletinFamily.SCANIA_RET_4_BLINK,"RET 47"))
        assertNotNull(c.lookup(BulletinFamily.SCANIA_RET_1548413,"RET 2"))
        assertNull(c.lookup(BulletinFamily.SCANIA_RET_1548413,"2"))
        assertTrue(c.lookup(BulletinFamily.SCANIA_GMS_ALLISON_REF,"GMS 536")!!.description.contains("126 °C"))
        assertNull(c.lookup(BulletinFamily.SCANIA_GMS_1548413,"GMS 536"))
        assertNull(c.lookup(BulletinFamily.SCANIA_GMS_ALLISON_REF,"P0218"))
        assertEquals(TruckSystem.RETARDER,MiniModelWorkshopIndex.systemFor("bulletin:SCANIA_RET_4_BLINK"))
    }
    @Test fun scaniaR3ScopedCodesAndMeasurements() {
        val c=TruckBulletinCatalog
        val b=BulletinFamily.SCANIA_EBS2_BLINK
        val a=BulletinFamily.SCANIA_APS_LEGACY
        val e=BulletinFamily.SCANIA_EEC3_LEGACY
        assertEquals(72,c.entries.count{it.family==BulletinFamily.SCANIA_EBS2_BLINK})
        assertEquals(32,c.entries.count{it.family==BulletinFamily.SCANIA_APS_LEGACY})
        assertEquals(36,c.entries.count{it.family==BulletinFamily.SCANIA_EEC3_LEGACY})
        assertTrue(c.lookup(b,"3/2")!!.description.contains("4,55–5,45 В"))
        assertTrue(c.lookup(b,"7/1")!!.description.contains("950–1930 Ом"))
        assertNull(c.lookup(b,"2/1"))
        assertNull(c.lookup(b,"SPN 3 FMI 2"))
        assertTrue(c.lookup(a,"APS 128")!!.description.contains("30 В"))
        assertTrue(c.lookup(a,"APS 647")!!.description.contains("не целевое"))
        assertNull(c.lookup(a,"128"))
        assertNull(c.lookup(e,"APS 128"))
        assertEquals("blink",TruckReferenceExport.bulletinFormat(b))
        assertEquals(TruckSystem.BRAKES,MiniModelWorkshopIndex.systemFor("bulletin:"+a.name))
        assertEquals(TruckSystem.AFTERTREATMENT,MiniModelWorkshopIndex.systemFor("bulletin:"+e.name))
    }
    @Test fun scaniaCoordinatorPreservesNamespaceAndScope() {
        val c=TruckBulletinCatalog
        val f=BulletinFamily.SCANIA_COO_LEGACY
        assertEquals(46,c.entries.count{it.family==f})
        assertTrue(c.lookup(f,"COO 4")!!.description.contains("CAN"))
        assertTrue(c.lookup(f,"COO 27")!!.description.contains("5 минут"))
        assertTrue(c.lookup(f,"COO 41")!!.description.contains("заднего"))
        assertNull(c.lookup(f,"4"))
        assertNull(c.lookup(f,"COO 4000"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"COO 4"))
        assertTrue(c.lookup(BulletinFamily.SCANIA_EMS_S6,"2400")!!.description.contains("остановить"))
        assertEquals("manufacturer_display_code",TruckReferenceExport.bulletinFormat(f))
        assertEquals(TruckSystem.VEHICLE_CONTROL,MiniModelWorkshopIndex.systemFor("bulletin:"+f.name))
    }
    @Test fun scaniaOldCodesDoNotConvertAcrossFormats() {
        val c=TruckBulletinCatalog
        assertNotNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"4102"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"83"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"SPN 4102 FMI 0"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"4103"))
        assertNull(c.lookup(BulletinFamily.VOLVO_ISHIFT_CD,"4102"))
    }
    @Test fun scaniaRangesKeepScopeAndAmbiguity() {
        val c=TruckBulletinCatalog
        val f=BulletinFamily.SCANIA_EMS_S6
        assertTrue(c.lookup(f,"1100")!!.description.contains("оба"))
        assertTrue(c.lookup(f,"c706")!!.description.contains("16-литровое"))
        assertNull(c.lookup(f,"C707"))
        assertNull(c.lookup(f,"ES00")) // unclear transcription
        assertNull(c.lookup(f,"0")) // no fault
        assertNull(c.lookup(f,"58")) // flash code is not ECU DTC
        assertNull(c.lookup(BulletinFamily.WEICHAI_EDC17,"C706"))
    }
    @Test fun yamzAndMercedesKeepOriginalCodeFormat() {
        val c=TruckBulletinCatalog
        val y=BulletinFamily.YAMZ_EDC7_NO_OBD
        val e=BulletinFamily.YAMZ_EDC17_CAN
        val m=BulletinFamily.MB_LEGACY_GS
        assertEquals(45,c.entries.count { it.family==y })
        assertEquals(8,c.entries.count { it.family==e })
        assertEquals(108,c.entries.count { it.family==m })
        assertNotNull(c.lookup(y,"1-1-2 SPN 190 FMI 12"))
        assertNull(c.lookup(y,"SPN 190 FMI 12"))
        assertNull(c.lookup(y,"1-1-2"))
        assertTrue(c.lookup(y,"1-1-6 SPN 970 FMI 4")!!.description.contains("превышение"))
        assertNotNull(c.lookup(e,"U0076 SPN 522003 FMI 12"))
        assertNull(c.lookup(e,"U0076"))
        assertNotNull(c.lookup(m,"0160"))
        assertNull(c.lookup(m,"160"))
        assertNull(c.lookup(m,"GS 05"))
        assertTrue(c.lookup(m,"1080")!!.description.contains("Тест"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun cumminsSourceAddressAndAllisonLiteralCodes() {
        val c=TruckBulletinCatalog
        val net=BulletinFamily.CUMMINS_J1939_IK1200101
        val allison=BulletinFamily.ALLISON_3000_4000_GEN5_6
        assertEquals(2,c.entries.count { it.family==net })
        assertEquals(153,c.entries.count { it.family==allison })
        assertTrue(c.lookup(net,"SA 0 SPN 639 FMI 9")!!.description.contains("285"))
        assertNull(c.lookup(net,"SPN 639 FMI 9"))
        assertNull(c.lookup(net,"SA 3 SPN 639 FMI 9"))
        assertNotNull(c.lookup(allison,"c1312"))
        assertNotNull(c.lookup(allison,"P077F"))
        assertNull(c.lookup(allison,"P077E"))
        assertNull(c.lookup(allison,"P077F-00"))
        assertNull(c.lookup(BulletinFamily.MB_LEGACY_GS,"P077F"))
    }
    @Test fun volvoTransmissionAndObservedDafAreSeparated() {
        val c=TruckBulletinCatalog
        val t=BulletinFamily.VOLVO_ISHIFT_2009_NA
        val s=BulletinFamily.VOLVO_SELECTOR_2009_NA
        val e=BulletinFamily.DAF_XF105_AUTOCOM_EBS
        val st=BulletinFamily.DAF_XF105_AUTOCOM_STONERIDGE
        assertEquals(23,c.entries.count{it.family==t})
        assertEquals(12,c.entries.count{it.family==s})
        assertEquals(14,c.entries.count{it.family.name.startsWith("DAF_XF105_AUTOCOM_")})
        assertTrue(c.lookup(t,"MID 130 PID 37 FMI 1")!!.description.contains("5 бар"))
        assertTrue(c.lookup(t,"MID 130 PID 158 FMI 0")!!.description.contains("12 В"))
        assertNotNull(c.lookup(t,"MID 130 SID 231 FMI 2"))
        assertNull(c.lookup(s,"MID 223 SID 231 FMI 2"))
        assertNotNull(c.lookup(s,"MID 223 PSID 36 FMI 12"))
        assertNull(c.lookup(s,"MID 130 PSID 36 FMI 12"))
        assertNotNull(c.lookup(e,"6464"))
        assertNull(c.lookup(BulletinFamily.DAF_EBS2_DAVIE_XD,"6464"))
        assertNotNull(c.lookup(st,"0004"))
        assertNull(c.lookup(st,"4"))
        assertNull(c.lookup(st,"0005B1"))
        val rows=TruckReferenceExport.rows().filter{it.family.startsWith("bulletin:DAF_XF105_AUTOCOM_")}
        assertEquals(14,rows.size)
        assertTrue(rows.all{it.format=="observed_autocom_report_code"})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun volvoVecuPreservesMidAndParameterType() {
        val c=TruckBulletinCatalog
        val v=BulletinFamily.VOLVO_VECU_2007_NA
        val i=BulletinFamily.VOLVO_VN_MID140_FSB381014
        assertEquals(67,c.entries.count{it.family==v})
        assertEquals(1,c.entries.count{it.family==i})
        assertTrue(c.lookup(v,"MID 144 PID 46 FMI 3")!!.description.contains("4,5 В"))
        assertTrue(c.lookup(v,"MID 144 PID 46 FMI 3")!!.source.endsWith("#page=9"))
        assertTrue(c.lookup(v,"MID 144 PSID 23 FMI 3")!!.description.contains("противоречива"))
        assertNull(c.lookup(v,"MID 144 PPID 46 FMI 3"))
        assertNull(c.lookup(v,"SPN 46 FMI 3"))
        assertNull(c.lookup(v,"MID 140 PID 46 FMI 3"))
        assertNull(c.lookup(v,"MID 144 PID 46 FMI 2"))
        assertNotNull(c.lookup(i,"MID 140 PSID 201 FMI 12"))
        assertNull(c.lookup(i,"MID 140 PSID 201 FMI 9"))
        assertNull(c.lookup(v,"MID 140 PSID 201 FMI 12"))
        assertEquals(67,TruckReferenceExport.rows().count{it.family=="bulletin:VOLVO_VECU_2007_NA"})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun wabcoAirAndRadarUseExactManualScopedKeys() {
        val c=TruckBulletinCatalog
        val e=BulletinFamily.WABCO_EAP_MM1696
        val r=BulletinFamily.WABCO_ONGUARD_MM1306
        assertEquals(22,c.entries.count{it.family==e})
        assertEquals(85,c.entries.count{it.family==r})
        assertTrue(c.lookup(e,"SPN 520310 FMI 7")!!.description.contains("Только ECAD"))
        assertTrue(c.lookup(e,"SPN 1052 FMI 3")!!.source.endsWith("#page=18"))
        assertNull(c.lookup(e,"SPN 520310 FMI 3"))
        assertNull(c.lookup(e,"SPN 517503 FMI 14"))
        assertNull(c.lookup(r,"SPN 520310 FMI 7"))
        assertTrue(c.lookup(r,"SPN 517503 FMI 14")!!.description.contains("перекрыт"))
        assertTrue(c.lookup(r,"SPN 517996 FMI 7")!!.source.endsWith("#page=29"))
        assertNull(c.lookup(r,"SPN 517996 FMI 8"))
        assertNull(c.lookup(r,"517996"))
        val exported=TruckReferenceExport.rows()
        assertEquals(22,exported.count{it.family=="bulletin:WABCO_EAP_MM1696"})
        assertEquals(85,exported.count{it.family=="bulletin:WABCO_ONGUARD_MM1306"})
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun allisonContinuationAndNewBulletinsStayScoped() {
        val c=TruckBulletinCatalog
        val a=BulletinFamily.ALLISON_3000_4000_GEN5_6
        val p=BulletinFamily.PACCAR_TX_T024
        val d=BulletinFamily.DETROIT_ACM3_24CSA08
        assertTrue(c.lookup(a,"P0968")!!.source.endsWith("#page=126"))
        assertTrue(c.lookup(a,"U1403")!!.source.endsWith("#page=132"))
        assertNotNull(c.lookup(a,"U0100"))
        assertNull(c.lookup(a,"U1403-00"))
        assertEquals(6,c.entries.count { it.family==p })
        assertEquals(1,c.entries.count { it.family==d })
        assertNotNull(c.lookup(p,"FC 215 SPN 37 FMI 21"))
        assertNull(c.lookup(p,"SPN 37 FMI 21"))
        assertNull(c.lookup(p,"FC 215 SPN 37 FMI 3"))
        assertNotNull(c.lookup(d,"SPN 3711 FMI 31"))
        assertNull(c.lookup(BulletinFamily.DETROIT_ACM_EPA10,"SPN 3711 FMI 31"))
        assertTrue(TruckReferenceExport.rows().any { it.family=="bulletin:PACCAR_TX_T024" && it.code=="FC 215 SPN 37 FMI 21" })
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun dafLegacyZfCodesStayInTheirOwnNamespace(){
        val c=TruckBulletinCatalog
        val a=BulletinFamily.DAF_AS_TRONIC_DAVIE_XD
        val i=BulletinFamily.DAF_ZF_INTARDER_EST42
        assertEquals(60,c.entries.count{it.family==a})
        assertEquals(37,c.entries.count{it.family==i})
        assertTrue(c.lookup(a,"3117")!!.description.contains("обучение"))
        assertTrue(c.lookup(i,"72-16")!!.description.contains("Перенапряжение"))
        assertNull(c.lookup(a,"SPN 190 FMI 0"))
        assertNull(c.lookup(i,"7216"))
        assertNull(c.lookup(i,"SPN 72 FMI 16"))
        assertNull(c.lookup(i,"3117"))
        assertNull(c.lookup(a,"72-16"))
        assertNull(c.lookup(a,"3099")) // text extraction groups adjacent rows; deferred
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun manPanelAndDafBrakeStaySeparate(){
        val c=TruckBulletinCatalog
        val m=BulletinFamily.MAN_STONERIDGE_BASELINE_HIGHLINE
        val d=BulletinFamily.DAF_EBS2_DAVIE_XD
        assertEquals(32,c.entries.count{it.family==m})
        assertEquals(84,c.entries.count{it.family==d})
        assertTrue(c.lookup(m,"SPN 00168 FMI 1")!!.description.contains("Повышенное"))
        assertTrue(c.lookup(m,"SPN 00168 FMI 2")!!.description.contains("Пониженное"))
        assertNull(c.lookup(m,"SPN 168 FMI 1"))
        assertNull(c.lookup(m,"SPN 00168 FMI 0"))
        assertNull(c.lookup(m,"SPN 08125 FMI 4"))
        assertTrue(c.lookup(d,"24-48")!!.description.contains("Задний левый"))
        assertTrue(c.lookup(d,"43-75")!!.description.contains("прицепом"))
        assertNull(c.lookup(d,"24-43"))
        assertNull(c.lookup(d,"SPN 24 FMI 48"))
        assertNull(c.lookup(m,"24-48"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun zbrTypeAndDmciPCodesAreNotGenericFmi(){
        val c=TruckBulletinCatalog
        val z=BulletinFamily.MAN_ZBR_SOURCE_TYPE
        val d=BulletinFamily.DAF_DMCI_P_REFERENCE
        assertEquals(69,c.entries.count{it.family==z})
        assertEquals(25,c.entries.count{it.family==d})
        assertTrue(c.lookup(z,"SPN 04400 TYPE 6")!!.description.contains("питание"))
        assertNull(c.lookup(z,"SPN 04400 FMI 6"))
        assertNull(c.lookup(z,"SPN 4400 TYPE 6"))
        assertNull(c.lookup(z,"SPN 06027 TYPE 8")) // no type in source row
        assertNull(c.lookup(z,"SPN 05600 TYPE 0")) // ambiguous no-fault/control-unit status
        assertNotNull(c.lookup(z,"SPN 06022 TYPE 4"))
        assertNotNull(c.lookup(d,"P0087"))
        assertNull(c.lookup(d,"P0087-00"))
        assertNull(c.lookup(BulletinFamily.DAF_EBS2_DAVIE_XD,"P0087"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun manEdc7PartialAndExactAndFfrAreSeparate(){
        val c=TruckBulletinCatalog
        val s=BulletinFamily.MAN_EDC7_SPN_PARTIAL
        val e=BulletinFamily.MAN_EDC7_INJECTOR_PAIRS
        val f=BulletinFamily.MAN_FFR_DISPLAY_TYPE
        assertEquals(78,c.entries.count{it.family==s})
        assertEquals(12,c.entries.count{it.family==e})
        // MAN package: 78 component keys + 12 injector pairs + 18 FFR keys.
        assertEquals(18,ManEdcFfrReference.entries.count{it.family==f})
        assertEquals(18,c.entries.count{it.family==f})
        assertTrue(c.lookup(s,"SPN 175")!!.description.contains("Неоднозначная"))
        assertNull(c.lookup(s,"SPN 175 FMI 0"))
        assertTrue(c.lookup(e,"SPN 651 FMI 4")!!.description.contains("разрыв"))
        assertNull(c.lookup(e,"SPN 651 FMI 5"))
        assertNull(c.lookup(e,"SPN 651"))
        assertNotNull(c.lookup(f,"FFR 00033 03"))
        assertNull(c.lookup(f,"FFR 33 03"))
        assertNull(c.lookup(f,"FFR 00033"))
        assertNull(c.lookup(f,"SPN 33 FMI 3"))
        assertFalse(TruckCatalog.liveReadAllowed())
        assertTrue(TruckReferenceExport.rows().filter{it.family=="bulletin:MAN_EDC7_SPN_PARTIAL"}.all{it.format=="spn_component_only"})
    }
    @Test fun ivecoBlinkAndRenaultObservedCodeFormats(){
        val c=TruckBulletinCatalog
        val b=BulletinFamily.IVECO_EDC_BLINK_MS62_REFERENCE
        val e=BulletinFamily.RENAULT_PREMIUM_DXI11_2009_ENGINE_OBS
        val s=BulletinFamily.RENAULT_PREMIUM_2009_EBS_BASIC_OBS
        val a=BulletinFamily.RENAULT_PREMIUM_2009_AIR_DRYER_OBS
        assertEquals(40,c.entries.count{it.family==BulletinFamily.IVECO_EDC_BLINK_MS62_REFERENCE})
        assertEquals(4,c.entries.count{it.family==BulletinFamily.RENAULT_PREMIUM_DXI11_2009_ENGINE_OBS})
        assertEquals(12,c.entries.count{it.family==BulletinFamily.RENAULT_PREMIUM_2009_EBS_BASIC_OBS})
        assertEquals(2,c.entries.count{it.family==BulletinFamily.RENAULT_PREMIUM_2009_AIR_DRYER_OBS})
        assertNotNull(c.lookup(b,"5.6"))
        assertNull(c.lookup(b,"7.7")) // source ambiguous 77
        assertNull(c.lookup(b,"56"))
        assertNotNull(c.lookup(e,"MID 128 PSID 162 FMI 2"))
        assertNull(c.lookup(e,"MID 128 SID 162 FMI 2"))
        assertNull(c.lookup(e,"MID 136 SID 231 FMI 2"))
        assertNotNull(c.lookup(s,"MID 136 SID 231 FMI 2"))
        assertNull(c.lookup(s,"MID 136 SID 67 FMI 2"))
        assertTrue(c.lookup(s,"MID 136 SID 67 FMI 14")!!.description.contains("не уточнён"))
        assertNotNull(c.lookup(a,"MID 185 PPID 306 FMI 0"))
        assertNull(c.lookup(a,"MID 185 PID 306 FMI 0"))
        assertNull(c.lookup(a,"MID 185 PPID 305 FMI 0")) // page image unavailable
        assertTrue(TruckReferenceExport.rows().filter{it.family.startsWith("bulletin:RENAULT_PREMIUM_")}.all{it.format=="observed_report_mid_code"})
    }
    @Test fun dongfengChinaIvRetainsAllThreeFields(){
        val c=TruckBulletinCatalog
        val f=BulletinFamily.DONGFENG_D310_CUMMINS_CHINA_IV
        assertEquals(153,c.entries.count{it.family==f})
        assertNotNull(c.lookup(f,"FC 197 SPN 111 FMI 18"))
        assertNull(c.lookup(f,"FC 197 SPN 111 FMI 1"))
        assertNull(c.lookup(f,"SPN 111 FMI 18"))
        assertNull(c.lookup(f,"FC 197"))
        assertTrue(c.lookup(f,"FC 122 SPN 102 FMI 3")!!.description.contains("противоречив"))
        assertNotNull(c.lookup(f,"FC 2371 SPN 1074 FMI 3"))
        assertNull(c.lookup(f,"FC 2371 SPN 1074 FMI 4"))
        assertNull(c.lookup(BulletinFamily.CUMMINS_J1939_IK1200101,"FC 285 SPN 639 FMI 9"))
        assertTrue(TruckReferenceExport.rows().filter{it.family=="bulletin:DONGFENG_D310_CUMMINS_CHINA_IV"}.all{it.format=="manufacturer_fc_spn_fmi"})
    }
    @Test fun chineseExtendedDtcKeepsSuffixAndFamily(){
        val c=TruckBulletinCatalog
        val w=BulletinFamily.WEICHAI_WISE10_EXTENDED
        val a=BulletinFamily.WEICHAI_WISE13A_EXTENDED
        val f=BulletinFamily.FAST_AMT_EXTENDED
        assertEquals(85,c.entries.count{it.family==w})
        assertEquals(54,c.entries.count{it.family==a})
        // Original FAST source contributes 18; the next source adds 36.
        assertEquals(18,ChineseExtendedDtcReference.entries.count{it.family==f})
        assertEquals(72,c.entries.count{it.family==f})
        assertNotNull(c.lookup(w,"p0645f0 SPN 519701 FMI 5"))
        assertNull(c.lookup(w,"P0645 SPN 519701 FMI 5"))
        assertNull(c.lookup(w,"SPN 519701 FMI 5"))
        assertTrue(c.lookup(a,"P007A84 SPN 8488 FMI 4")!!.description.contains("противоречиво"))
        assertNull(c.lookup(w,"P007A84 SPN 8488 FMI 4"))
        assertNotNull(c.lookup(f,"P1A030A SPN 522331 FMI 5"))
        assertNull(c.lookup(f,"P1A030A SPN 522331 FMI 4"))
        assertNull(c.lookup(f,"P1A0312 SPN 522332 FMI 20"))
        assertNull(c.lookup(BulletinFamily.WEICHAI_EDC17,"P0645F0 SPN 519701 FMI 5"))
        assertTrue(TruckReferenceExport.rows().filter{it.family in setOf("bulletin:WEICHAI_WISE10_EXTENDED","bulletin:WEICHAI_WISE13A_EXTENDED","bulletin:FAST_AMT_EXTENDED")}.all{it.format=="extended_dtc_spn_fmi"})
    }
    @Test fun yuchaiEcasFastExactSourceKeys(){
        val c=TruckBulletinCatalog
        val ce=BulletinFamily.YUCHAI_CE108_REFERENCE
        val de=BulletinFamily.YUCHAI_DELPHI_REFERENCE
        val ei=BulletinFamily.YUCHAI_ECI_REFERENCE
        val ec=BulletinFamily.SHACMAN_ECAS_NBR_REFERENCE
        val f=BulletinFamily.FAST_AMT_EXTENDED
        assertEquals(36,c.entries.count{it.family==ce})
        assertEquals(54,c.entries.count{it.family==de})
        assertEquals(37,c.entries.count{it.family==ei})
        assertEquals(72,c.entries.count{it.family==ec})
        assertEquals(72,c.entries.count{it.family==f})
        assertTrue(c.lookup(ce,"P0269 SPN 5360 FMI 13")!!.description.contains("четырёхцилиндрового"))
        assertNull(c.lookup(de,"P0269 SPN 5360 FMI 13"))
        assertNotNull(c.lookup(de,"P00BA SPN 1442 FMI 17"))
        assertNotNull(c.lookup(ei,"P016B SPN 4236 FMI 0"))
        assertNull(c.lookup(ei,"P016B SPN 4236 FMI 1"))
        assertNotNull(c.lookup(ec,"P0302C9 SPN 713 FMI 3"))
        assertNull(c.lookup(ec,"P0102C9 SPN 713 FMI 1"))
        assertNotNull(c.lookup(f,"P1A0312 SPN 522333 FMI 5"))
        assertNotNull(c.lookup(f,"P1A0326 SPN 522329 FMI 22"))
        assertNull(c.lookup(f,"P1A0326 SPN 522329 FMI 5"))
        assertTrue(TruckReferenceExport.rows().filter{it.family=="bulletin:YUCHAI_CE108_REFERENCE"}.all{it.format=="manufacturer_dtc_spn_fmi"})
    }
    @Test fun shacmanBrakeFamiliesPreserveFullCodeAndSource(){
        val c=TruckBulletinCatalog
        val abs=BulletinFamily.SHACMAN_ABS_NBR_REFERENCE
        val ebs=BulletinFamily.SHACMAN_EBS_NBR_REFERENCE
        assertEquals(74,c.entries.count{it.family==abs})
        assertEquals(245,c.entries.count{it.family==ebs})
        assertNotNull(c.lookup(abs,"C101011 SPN 795 FMI 6"))
        assertNull(c.lookup(abs,"C101011 SPN 795 FMI 4"))
        assertNull(c.lookup(abs,"C1010 SPN 795 FMI 6"))
        assertTrue(c.lookup(abs,"C103A1A SPN 792 FMI 6")!!.description.contains("сверки"))
        assertNotNull(c.lookup(abs,"U300617 SPN 627 FMI 3"))
        assertNotNull(c.lookup(ebs,"B1C0100 SPN 412 FMI 0"))
        assertNull(c.lookup(abs,"B1C0100 SPN 412 FMI 0"))
        assertNotNull(c.lookup(ebs,"B1C8A00 SPN 35484 FMI 0")) // page 4 now reviewed
        assertTrue(c.lookup(ebs,"B178B00 SPN 35735 FMI 0")!!.source.endsWith("?pg=2"))
        assertTrue(TruckReferenceExport.rows().filter{it.family in setOf("bulletin:SHACMAN_ABS_NBR_REFERENCE","bulletin:SHACMAN_EBS_NBR_REFERENCE")}.all{it.format=="extended_dtc_spn_fmi"})
    }
    @Test fun shacmanElectronicsExactKeysAndIndependentFamilies(){
        val c=TruckBulletinCatalog
        val g=BulletinFamily.SHACMAN_GATEWAY_NBR_REFERENCE
        val i=BulletinFamily.SHACMAN_IC_NBR_REFERENCE
        val v=BulletinFamily.SHACMAN_VCU_NBR_REFERENCE
        val b=BulletinFamily.SHACMAN_BRAKE_BOOSTER_NBR_REFERENCE
        val d=BulletinFamily.SHACMAN_DMS_NBR_REFERENCE
        assertEquals(18,c.entries.count{it.family==BulletinFamily.SHACMAN_GATEWAY_NBR_REFERENCE})
        assertEquals(31,c.entries.count{it.family==BulletinFamily.SHACMAN_IC_NBR_REFERENCE})
        assertEquals(17,c.entries.count{it.family==BulletinFamily.SHACMAN_VCU_NBR_REFERENCE})
        assertEquals(18,c.entries.count{it.family==BulletinFamily.SHACMAN_BRAKE_BOOSTER_NBR_REFERENCE})
        assertEquals(12,c.entries.count{it.family==BulletinFamily.SHACMAN_DMS_NBR_REFERENCE})
        assertNotNull(c.lookup(g,"U100000 SPN 521016 FMI 20"))
        assertNull(c.lookup(g,"U100000 SPN 521016 FMI 21"))
        assertNull(c.lookup(g,"U1000 SPN 521016 FMI 20"))
        assertNotNull(c.lookup(i,"U100710 SPN 521009 FMI 17"))
        assertTrue(c.lookup(i,"U100710 SPN 521009 FMI 17")!!.source.endsWith("?pg=2"))
        assertNull(c.lookup(i,"B110003 SPN 521069 FMI 1"))
        assertNull(c.lookup(v,"P150005 SPN 521051 FMI 13")) // awaiting approval in source
        assertNotNull(c.lookup(v,"P150006 SPN 589 FMI 19"))
        assertNotNull(c.lookup(b,"P1A0505 SPN 522362 FMI 5"))
        assertNull(c.lookup(BulletinFamily.SHACMAN_EBS_NBR_REFERENCE,"P1A0505 SPN 522362 FMI 5"))
        assertNotNull(c.lookup(d,"U100F08 SPN 524174 FMI 9"))
        assertNull(c.lookup(g,"U100F08 SPN 524174 FMI 9"))
        assertTrue(TruckReferenceExport.rows().filter{it.family in setOf("bulletin:SHACMAN_GATEWAY_NBR_REFERENCE","bulletin:SHACMAN_IC_NBR_REFERENCE","bulletin:SHACMAN_VCU_NBR_REFERENCE","bulletin:SHACMAN_BRAKE_BOOSTER_NBR_REFERENCE","bulletin:SHACMAN_DMS_NBR_REFERENCE")}.all{it.format=="extended_dtc_spn_fmi"})
    }
    @Test fun oemIndexDoesNotClaimVehicleCoverage() {
        assertEquals(6,TruckOemSourceIndex.entries.size)
        assertTrue(TruckOemSourceIndex.entries.all { r -> TruckCatalog.candidates.any { it.maker==r.maker } })
        assertNull(TruckOemSourceIndex.find("КамАЗ"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun kamazBlinkCodesPreserveSeparatorsAndAmbiguity() {
        val c=TruckBulletinCatalog
        assertEquals(120,c.entries.count { it.family==BulletinFamily.KAMAZ_EDC7_BLINK })
        assertTrue(c.lookup(BulletinFamily.KAMAZ_EDC7_BLINK,"2-2-1")!!.description.contains("двух"))
        assertNull(c.lookup(BulletinFamily.KAMAZ_EDC7_BLINK,"221"))
        assertNull(c.lookup(BulletinFamily.SCANIA_EMS_S6,"2-2-1"))
    }
    @Test fun expandedKamazAndWeichaiKeysStayScoped() {
        val c=TruckBulletinCatalog
        val kam=BulletinFamily.KAMAZ_EDC7_BLINK
        val edc=BulletinFamily.WEICHAI_EDC17
        val wise=BulletinFamily.WEICHAI_WISE15C
        assertEquals(165,c.entries.count { it.family==edc })
        assertEquals(102,c.entries.count { it.family==wise })
        assertTrue(c.lookup(kam,"1-1-4")!!.description.contains("либо"))
        assertTrue(c.lookup(kam,"5-3-1")!!.description.contains("4"))
        assertNull(c.lookup(kam,"5-2-1")) // test activity, not fault
        assertNull(c.lookup(kam,"1-4-9"))
        assertNotNull(c.lookup(edc,"122 P0335 SPN 4203 FMI 12"))
        assertNull(c.lookup(edc,"P0335 SPN 4203 FMI 12"))
        assertNotNull(c.lookup(wise,"P0524 SPN 100 FMI 17"))
        assertNull(c.lookup(wise,"P0524 SPN 100 FMI 18"))
        assertNull(c.lookup(edc,"P0524 SPN 100 FMI 17"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
    @Test fun weichaiExpansionPreservesContradictionsAndCompositeKeys(){
        val c=TruckBulletinCatalog
        val e=BulletinFamily.WEICHAI_EDC17
        val w=BulletinFamily.WEICHAI_WISE15C
        assertTrue(c.lookup(e,"142 P0202 SPN 1414 FMI 5")!!.description.contains("порядок работы 5"))
        assertTrue(c.lookup(e,"212 P1047 SPN 520289 FMI 4")!!.description.contains("противоречие"))
        assertNull(c.lookup(e,"223 SPN 597 FMI 7")) // missing P-code in source, not a complete composite key
        assertTrue(c.lookup(w,"P0192 SPN 157 FMI 18")!!.description.contains("прерывании"))
        assertTrue(c.lookup(w,"P0562 SPN 168 FMI 0")!!.description.contains("противоречие"))
        assertNull(c.lookup(w,"P0192 SPN 157 FMI 4"))
        assertNull(c.lookup(w,"P0202 SPN 1414 FMI 5"))
        assertNull(c.lookup(e,"P0192 SPN 157 FMI 18"))
        assertNotNull(c.lookup(e,"234 P0101 SPN 1694 FMI 18"))
        assertNull(c.lookup(e,"234 P0101 SPN 1694 FMI 19"))
    }
    @Test fun chineseCompositeKeysKeepAllComponents() {
        val c=TruckBulletinCatalog
        val a=c.lookup(BulletinFamily.WEICHAI_EDC17,"111 P0607 SPN 520201 FMI 19")
        val b=c.lookup(BulletinFamily.WEICHAI_EDC17,"111 P0607 SPN 522058 FMI 19")
        assertNotNull(a);assertNotNull(b);assertNotEquals(a!!.description,b!!.description)
        assertNull(c.lookup(BulletinFamily.WEICHAI_EDC17,"111 P0607"))
        assertNull(c.lookup(BulletinFamily.WEICHAI_WISE15C,"111 P0607 SPN 520201 FMI 19"))
        assertNotNull(c.lookup(BulletinFamily.WEICHAI_WISE15C,"P250C SPN 98 FMI 4"))
        assertNull(c.lookup(BulletinFamily.WEICHAI_WISE15C,"P250C SPN 98 FMI 3"))
        assertNotNull(c.lookup(BulletinFamily.SINOTRUK_MC_CHINA_VI,"P20DD SPN 524003 FMI 1"))
        assertNull(c.lookup(BulletinFamily.SINOTRUK_MC_CHINA_VI,"P20DD"))
    }
    @Test fun scrBulletinKeepsExactPairAndFcAsReferenceOnly(){
        val c=TruckBulletinCatalog
        val e=BulletinFamily.NAVISTAR_SCR_IK0700079
        assertEquals(8,c.entries.count{it.family==e})
        assertTrue(c.lookup(e,"SPN 3364 FMI 10")!!.description.contains("4277"))
        assertTrue(c.lookup(e,"SPN 3363 FMI 16")!!.description.contains("1713"))
        assertTrue(c.lookup(e,"SPN 3364 FMI 18")!!.description.contains("3867"))
        assertTrue(c.lookup(e,"SPN 3364 FMI 4")!!.description.contains("1685"))
        assertFalse(c.lookup(e,"SPN 3516 FMI 10")!!.description.contains("4277"))
        assertNull(c.lookup(e,"FC 4277"))
        assertNull(c.lookup(e,"SPN 3364 FMI 11"))
        assertNull(c.lookup(BulletinFamily.VOLVO_US17_US20,"SPN 3364 FMI 10"))
    }
    @Test fun eatonFc13UsesSeparateManualEditions(){
        val c=TruckBulletinCatalog
        for(f in listOf(BulletinFamily.EATON_FULLER_ADVANTAGE,BulletinFamily.EATON_ULTRASHIFT_PLUS)){
            assertTrue(c.lookup(f,"FC 13 FMI 8")!!.description.contains("нейтрали"))
            assertTrue(c.lookup(f,"FC 13 FMI 11")!!.description.contains("не получает"))
            assertNull(c.lookup(f,"FC 13 FMI 9"))
            assertNull(c.lookup(f,"SPN 751 FMI 8"))
        }
        assertNull(c.lookup(BulletinFamily.WEICHAI_EDC17,"FC 13 FMI 8"))
    }
    @Test fun suffixRequired() {
        val c=TruckBulletinCatalog
        assertNotNull(c.lookup(BulletinFamily.VOLVO_US17_US20," p207f-00 "))
        assertNull(c.lookup(BulletinFamily.VOLVO_US17_US20,"P207F"))
        assertNull(c.lookup(BulletinFamily.VOLVO_US17_US20,"P207F-01"))
    }
    @Test fun controllerAndGenerationMustMatch() {
        val c=TruckBulletinCatalog
        assertNotNull(c.lookup(BulletinFamily.DETROIT_MCM_GHG17,"SPN 1231 FMI 9"))
        assertNull(c.lookup(BulletinFamily.DETROIT_CPC_GHG17,"SPN 1231 FMI 9"))
        assertNull(c.lookup(BulletinFamily.DETROIT_MCM_GHG17,"SPN 3216 FMI 3"))
    }
    @Test fun legacyCodeNotConvertedToSpn() {
        val c=TruckBulletinCatalog
        assertNotNull(c.lookup(BulletinFamily.VOLVO_ISHIFT_CD,"MID 130 PID 160 FMI 2"))
        assertNull(c.lookup(BulletinFamily.VOLVO_ISHIFT_CD,"SPN 160 FMI 2"))
        assertFalse(TruckCatalog.liveReadAllowed())
    }
}
