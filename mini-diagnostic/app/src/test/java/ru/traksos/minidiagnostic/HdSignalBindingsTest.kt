package ru.traksos.minidiagnostic

import org.junit.Assert.*
import org.junit.Test

class HdSignalBindingsTest {
    private val frame = "0cf00400#507d870032ffffff"
    private fun query(vararg words:String) = HdSignalBindings.prepare(arrayOf(*words))

    @Test fun auxiliaryDisplaysAndSteeredAxlesAreNotSignalSources() {
        for (profile in listOf("9hdmb_ics_000003", "9hdmb_hus_000007", "9hdmb_asa_000005",
            "9hdsca_est1_1", "8hdmanrasec_1")) {
            assertTrue(query(if (profile in setOf("9hdmb_asa_000005","9hdsca_est1_1","8hdmanrasec_1")) "block=axle" else "block=display").accepts(profile, true))
            assertFalse(query("block=steering").accepts(profile, true))
            assertFalse(query("block=dash").accepts(profile, true))
        }
    }

    @Test fun specificTachographAndAirbagProfiles() {
        assertTrue(query("pgn=65132").accepts("9hdscatcosc_500k_1", true))
        assertFalse(query("pgn=65132").accepts("9hdscatcosc_250k_1", true))
        assertFalse(query("block=lane").accepts("9hdrenaultmid232", true))
        assertFalse(query("block=identified").accepts("9hdrenaultmid232", true))
        for(p in listOf("9hdsca_css2_1","9hdscacss_1","9hdmb_srs_00000a","9hdvolvo_srs_1","9hdrenault_srs_1","9hdvolvomid232_pid","9hdrenaultmid232")){
            assertTrue(query("block=srs","spn=4962").accepts(p,true))
            assertTrue(query("spn=4972").accepts(p,true))
            assertFalse(query("block=srs").accepts(p+"_dtc",true))
        }
    }

    @Test fun engineReferences() {
        val rpm = query("spn=190","sa=00",frame)
        for (name in listOf("8hdscaems_emd1_1","8hdmb_mcm_1","9hdvolvo_d13c_fh4_1",
            "9hdren_mid128_db_d11a_1","9hdmanedc17_1")) {
            assertTrue(rpm.accepts(name,true))
            assertFalse(rpm.accepts(name,false))
            assertTrue(rpm.describe(name).contains("1600.0"))
        }
        assertTrue(query("spn=4154","sa=00",frame).describe("8hdmb_mcm_1").contains("10.625"))
        assertTrue(query("spn=190","sa=00","0cf00400#ffffffffffffffff")
            .describe("8hdmb_mcm_1").contains("недоступно"))
    }
    @Test fun mixedGroups() {
        assertFalse(query("spn=95").accepts("8hdmb_bus_cpc_1",true))
        assertTrue(query("spn=95").accepts("8hdmb_mcm_1",true))
        assertFalse(query("spn=96").accepts("8hdmb_mcm_1",true))
        assertFalse(query("spn=598").accepts("8hdmb_ebs_1",true))
        assertTrue(query("spn=1087").accepts("9hdsca_aps2_1",true))
    }
    @Test fun noGuessing() {
        for (name in listOf("8hdscagmsopc4_1","9hdzf_astronic2_man","9hdallison_gen5_styr")) {
            assertTrue(query("pgn=61445").accepts(name,true))
            assertFalse(query("spn=190").accepts(name,true))
        }
        assertTrue(query("block=unknown").accepts("9hdscaemsother_1",true))
        assertNotNull(query(frame).error)
        assertNotNull(query(frame,"sa=10").error)
        assertNotNull(query(frame,"sa=00","pgn=61445").error)
        assertNotNull(query("sa=00","18daff00#507d870032ffffff").error)
        assertNotNull(query("spn=190","spn=513").error)
    }

    @Test fun exactCatalogVariants() {
        for (profile in listOf("9hdrenaultmid144","9hdvolvomid144_nr2","9hdvolvomid144_fe_fl")) {
            assertTrue(query("spn=168").accepts(profile,true))
            assertFalse(query("spn=168").accepts(profile+"_other",true))
        }
        assertTrue(query("spn=1088").accepts("9hdren_mid185_1",true))
        assertTrue(query("spn=513","sa=00",frame).describe("9hdscaoc9_euro6_2").contains("10.000 п.п."))
    }

    @Test fun derivedFromOneFrame() {
        fun ratio(input: String) = query("spn=161","sa=00","0cf00200#"+input)
            .describe("9hdzf_astronic2_man").substringAfter("Расчёт Mini")
        assertTrue(ratio("ff401fffff803eff").contains("2.000"))
        assertTrue(ratio("ff0000ffff803eff").contains("недоступно"))
        assertTrue(ratio("ff401fffffffffff").contains("недоступно"))
        assertTrue(query("spn=184","sa=00","18fef200#ffff0004ffffffff")
            .describe("9hdscaoc9_euro6_1").contains("50.000 л/100 км"))
    }

    @Test fun retarderScope() {
        val q = query("block=retarder","spn=520","sa=0f","0cf0000f#ff4bffffffff7dff")
        for (name in listOf("9hdmanintarder","9hdmanpritarder_1","9hdscagmsret_1",
            "9hdscagmsret_opc5_1","9hdvolvobus_mid222_retarder_1","9hdvolvobus_retarder_at2412c_1",
            "9hdvolvomid222_pid")) {
            assertTrue(q.accepts(name,true))
            assertTrue(q.describe(name).contains("-50.0 %"))
            assertFalse(q.accepts(name+"_dtc",true))
        }
        assertFalse(q.accepts("8hdmb_ebs_1",true))
    }

    @Test fun tachographIsSeparateFromVehicleSpeed() {
        val q=query("block=tacho","spn=1624","sa=22","0cfe6c22#ffffffff401f8050")
        for (name in listOf("8hdmb_tco_1","9hdrenaultmid220","9hdvolvobus_mid220_tachograph_1")) {
            assertTrue(q.accepts(name,true))
            assertTrue(q.describe(name).contains("80.5 км/ч"))
            assertFalse(q.accepts(name+"_dtc",true))
            assertFalse(query("spn=84").accepts(name,true))
        }
    }

    @Test fun suspensionEquipmentAndOtherProfiles() {
        val rear = "9hdvolvo_ecs3_4x2_rear_air_tractor"
        val noSensors = "9hdvolvobus_ecsgen2_b9_4x2_utan_tryckgivare"
        val full = "9hdmanecas2wabco_tgxcan_1"
        val pressure = query("block=suspension","spn=1725")
        assertTrue(pressure.accepts(full,true))
        assertFalse(pressure.accepts(rear,true))
        assertFalse(pressure.accepts(noSensors,true))
        assertTrue(query("spn=1727").accepts(rear,true))
        assertFalse(query("spn=1727").accepts(noSensors,true))
        assertTrue(query("spn=1724").accepts(noSensors,true))
        assertFalse(query("spn=1738").accepts(rear,true))
        assertTrue(query("block=dash","spn=917").accepts("9hdren_mid140_14",true))
        assertFalse(query("spn=917").accepts("9hdvolvobus_mid140_instrument_v37_05_dtc",true))
        assertTrue(query("block=climate","spn=170").accepts("9hdscaclimateacc3_1",true))
        assertFalse(query("spn=108").accepts("8hdmbbus_hvac_1",true))
        val levels=query("sa=21","18fe5921#007d007d647d9c7c")
        assertTrue(levels.describe(rear).contains("20.000 мм"))
        assertFalse(levels.describe(rear).contains("SPN 1721"))
        assertTrue(levels.describe(full).contains("SPN 1721"))
    }

    @Test fun oneSensorDoesNotImplyTwoSides() {
        val single = "9hdvolvo_fe_rear_air_1sensor"
        assertTrue(query("spn=1754").accepts(single,true))
        for (spn in listOf(1723,1724,1727,1738)) assertFalse(query("spn="+spn).accepts(single,true))
        assertTrue(query("spn=1724").accepts("9hdvolvo_fe_rear_air_2sensor",true))
        assertFalse(query("spn=1721").accepts("9hdscasmselc3halvluft_1",true))
        assertTrue(query("spn=1721").accepts("9hdscasmselc3helluft_1",true))
        assertTrue(query("spn=918").accepts("9hdscaicl3_1",true))
    }

    @Test fun shiftAndGatewayScopes() {
        val shift = "9hdvolvobus_mid223_gearchanging_1"
        assertTrue(query("block=shift","spn=524").accepts(shift,true))
        assertFalse(query("spn=526").accepts(shift,true))
        assertFalse(query("spn=523").accepts(shift+"_dtc",true))
        assertTrue(query("block=fms","spn=190").accepts("9hdrenaultmid179",true))
        assertFalse(query("spn=513").accepts("9hdrenaultmid179",true))
    }

    @Test fun lampFeedbackOnly() {
        val q=query("block=light","spn=2350","sa=21","18fe4021#efffffffffffffff")
        for (name in listOf("8hdscavis_1","9hdvolvomid216_fe_fl","9hdvolvomid216_pid","9hdvolvobus_mid216_lightning_1","9hdrenaultmid216")) {
            assertTrue(q.accepts(name,true))
            assertTrue("2.0 код" in q.describe(name))
            assertFalse(q.accepts(name+"_dtc",true))
        }
        assertTrue(query("spn=170").accepts("9hdvolvomid146_pid",true))
        assertFalse(q.accepts("9hdvolvomid146_pid",true))
    }

    @Test fun faultOnlyProfilesAreNotLiveChannels() {
        for(name in listOf("9hdvolvo_mid128_dtc_egr","9hdvolvobus_mid130_zfgearbox_1_dtc","9hdvolvobus_mid144_vecu_1_dtc")) {
            assertTrue(query("block=unknown").accepts(name,true))
            assertTrue("Профиль ошибок" in query().describe(name))
            for(block in listOf("motor","gear","vehicle")) assertFalse(query("block="+block).accepts(name,true))
        }
    }

    @Test fun tireRadarLane(){
        val q=query("block=tire","spn=241","sa=21","18fef421#23af4026ff0a00ff")
        assertTrue("ось 3, позиция 4" in q.describe("9hdmantpm_1"))
        assertTrue(q.accepts("8hdmb_tpm_1",true))
        assertTrue(query("spn=1587").accepts("8hdvolvo_fls_1",true))
        assertTrue(query("spn=3565").accepts("8hdrenault_lpos_1",true))
        assertFalse(q.accepts("9hdscaflc1_1",true))
        assertTrue(query("spn=1586").accepts("8hdmb_rdf_1",true))
        assertTrue(query("spn=1700").accepts("8hdmanlgs_euro6_1",true))
        assertTrue(query("spn=3563").accepts("8hdscaocs_euro6_500k_1",true))
        assertFalse(query("spn=105").accepts("8hdscaocs_euro6_500k_1",true))
    }

    @Test fun identifiedDoesNotMeanDecoded() {
        val q=query("spn=1587")
        assertTrue("расхождение" in q.describe("9hdvolvomid219_pid"))
        assertFalse("расхождение" in q.describe("8hdvolvo_fls_1"))
        assertTrue(query("spn=241").accepts("9hdvolvomid166_pid",true))
        assertTrue("Иммобилайзер" in query().describe("9hdvolvomid163_pid"))
        assertFalse(q.accepts("9hdvolvomid163_pid",true))
    }

    @Test fun exactBodyBuilderAndSteeringRoles(){
        val q=query("block=pto","spn=186")
        for (p in listOf("8hdmb_psm_1","9hdmanksm_1","9hdrenault_bbm_1","9hdscabws1_1","9hdvolvomid249_pid")){
            assertTrue(q.accepts(p,true))
            assertTrue("SPN 186" in q.describe(p))
            assertFalse(q.accepts(p+"_dtc",true))
        }
        assertTrue(query("spn=1807").accepts("8hdmb_sas_1",true))
        assertFalse(query("spn=1807").accepts("9hdvolvomid184_pid",true))
    }

    @Test fun neighboursDoNotInheritSignals() {
        val peers = query("block=related")
        assertTrue(peers.accepts("9hdrenaultmid166", true))
        assertTrue(peers.describe("9hdrenaultmid166").contains("9hdvolvomid166_pid"))
        assertFalse(query("spn=241").accepts("9hdrenaultmid163", true))
        assertTrue(query("spn=241").accepts("9hdrenaultmid166", true))
        assertTrue(query("block=climate").accepts("9hdrenaultmid146", true))
        assertTrue(query("block=radar").accepts("9hdrenaultmid219", true))
        assertFalse(query("block=radar").accepts("9hdvolvo_dacu_1", true))
        for (p in listOf("8hdmb_bus_vrdu_1","8hdmb_vrdu_1","9hdvolvo_dacu_1","9hdrenault_dacu_1")) {
            assertTrue(query("block=adas").accepts(p,true))
            assertTrue(query("spn=1591").accepts(p,true))
            assertFalse(query("block=identified").accepts(p,true))
        }
        assertFalse(query("block=light").accepts("9hdsca_inl2_1", true))
        assertTrue(query("block=pack").accepts("9hdsca_bmu5_1", true))
        assertTrue(query("block=identified").accepts("9hdmb_bus_mux3_000001", true))
        assertFalse(query("block=identified").accepts("9hdmb_bus_mux3_000001_extra", true))
        assertFalse(peers.accepts("9hdvolvo_dacu_1", true))
        assertFalse(peers.accepts("8hdmanserviceresetptm_1", true))
        assertFalse(peers.accepts("9hdrenaultmid166_dtc", true))
        assertTrue(query("block=identified").accepts("9hdmb_cgw_all", true))
        assertFalse(query("block=identified").accepts("9hdmb_cgw_all", false))
    }

    @Test fun distinguishBodyAndChassisSystems() {
        for (p in listOf("9hdmb_rcm_00000e", "9hdmb_rcm_000014", "9hdman_it3_1"))
            assertTrue(query("pgn=61440").accepts(p, true))
        assertTrue(query("block=light").accepts("9hdsca_cuv3_1", true))
        assertFalse(query("block=radar").accepts("9hdmb_srrr_000008", true))
        assertFalse(query("block=identified").accepts("9hdmb_bm09_000500", true))
        assertTrue(query("block=pack").accepts("9hdmb_bm16_000500", true))
        assertFalse(query("spn=1727").accepts("9hdmb_clcr_000107_dtc", true))
    }

    @Test fun exactNavigationDoorAndEnergyReferences() {
        assertTrue(query("block=doors","spn=3413").accepts("8hdmb_dcm1_city",true))
        assertFalse(query("block=doors").accepts("9hdmb_dcmd_000005",true))
        assertTrue(query("block=navigation","spn=584").accepts("9hdvolvo_tgw_1",true))
        assertFalse(query("block=energy").accepts("9hdmb_bm04_000500",true))
        assertTrue(query("block=energy").accepts("9hdmbbus_enm_1",true))
        assertTrue(query("block=identified").accepts("9hdmb_unimog_stcu_0001",true))
    }

    @Test fun differentHeaterAndSteeringRoles() {
        assertTrue(query("spn=2927").accepts("9hdrenaultmid184",true))
        assertFalse(query("spn=1807").accepts("9hdrenaultmid184",true))
        assertFalse(query("spn=1687").accepts("9hdscaahsata_1",true))
        assertTrue(query("spn=1687").accepts("9hdscaahswta1_1",true))
        assertTrue(query("spn=914").accepts("8hdmb_ms_1",true))
    }

    @Test fun exactFinalScanProfiles() {
        for (p in listOf("9hdman_rom_1","8hdman_rom2_1"))
            assertTrue(query("pgn=65135").accepts(p,true))
        assertTrue(query("block=gear").accepts("9hdscaa5_1",true))
        assertTrue(query("block=heater").accepts("8hdmbskrzhe",true))
        assertTrue(query("block=unknown").accepts("8hdman_mms_1",true))
        assertFalse(query("block=brake").accepts("9hdvolvo_mid247_1",true))
        assertTrue(query().describe("9hdmb_icm_0003").contains("Unimog"))
    }

    @Test fun relatedFieldsStayWithinScope() {
        assertTrue(query("spn=1675").accepts("9hdrenaultmid163",true))
        assertFalse(query("spn=190").accepts("9hdrenaultmid163",true))
        assertTrue(query("spn=619").accepts("9hdsca_epb1_1",true))
        assertFalse(query("spn=117").accepts("9hdsca_epb1_1",true))
        assertTrue(query("spn=1390").accepts("9hdscagsc_1",true))
        assertFalse(query("spn=120").accepts("9hdmanpritarder_1",true))
        assertTrue(query("spn=120").accepts("9hdman_it3_1",true))
    }

    @Test fun packIsSystemContextOnly(){
        val q=query("block=pack","spn=5464")
        assertTrue(q.accepts("8hdvolvobus_hpcu_1",true))
        assertFalse(q.accepts("9hdmb_bm09_000500",true))
        assertTrue(q.describe("9hdmb_bm01_000500").contains("BM01"))
        assertTrue(q.describe("9hdmb_bm16_000500").contains("BM16"))
        assertFalse(query("spn=1809").accepts("9hdmanehla_can_1",true))
        assertTrue(query("spn=1811").accepts("9hdmanehla_can_1",true))
    }

    @Test fun ccvsScopes(){
        assertTrue(query("spn=601").accepts("9hdvolvomid250_pid",true))
        assertFalse(query("spn=601").accepts("8hdmb_ppc_1",true))
        assertTrue(query("spn=86").accepts("8hdmb_ppc_1",true))
        assertTrue(query("spn=976").accepts("9hdmanksm_1",true))
        assertFalse(query("spn=86").accepts("9hdmanksm_1",true))
    }

    @Test fun nonoxReferenceIsLimitedToFirstBank(){
        assertTrue(query("spn=4331").accepts("9hdman_nonox_1",true))
        assertFalse(query("spn=4384").accepts("9hdman_nonox_1",true))
        assertTrue(query("spn=4384").accepts("8hdmb_acm_2",true))
        assertTrue(query("block=dosing").describe("9hdman_nonox_1").contains("4186"))
    }

    @Test fun jointAndHeaterScopes(){
        assertTrue(query("spn=1120").accepts("9hdmb_atc_00000b",true))
        assertTrue(query("spn=1677").accepts("9hdscaahscts_1",true))
        assertFalse(query("spn=1687").accepts("9hdscaahscts_1",true))
        assertFalse(query("spn=1836").accepts("9hdvolvo_mid247_1",true))
    }

    @Test fun panelsDoNotInheritLampFeedback(){
        assertTrue(query("spn=2878").accepts("9hdrenault_sid_1",true))
        assertFalse(query("spn=2872").accepts("9hdrenault_sid_1",true))
        assertTrue(query("spn=2863").accepts("8hdmb_msf_1",true))
        assertFalse(query("spn=2352").accepts("8hdmb_msf_1",true))
    }

    @Test fun ioReferencesAreExact(){
        for(p in listOf("9hdmb_sch_000354","8hdvolvo_rciom_1","9hdrenault_cciom_1","9hdrenault_ciom_1","9hdrenault_fciom_1","9hdrenault_rciom_1","9hdvolvo_cciom_1","9hdvolvo_ciom_1","9hdvolvo_fciom_1","9hdvolvobus_cciom_1","9hdvolvobus_iocontrolunit_mid187_1")){
            assertTrue(query("block=io","spn=3935").accepts(p,true))
            assertFalse(query("block=io").accepts(p+"_dtc",true))
        }
        assertFalse(query("block=io").accepts("9hdvolvo_ddm_1",true))
    }
}
