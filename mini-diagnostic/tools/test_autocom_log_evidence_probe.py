import json
import unittest

from autocom_log_evidence_probe import config_probe, probe_log, decode_log


CONFIG=b'''<configuration><log4net><appender name="obd"><file><conversionPattern value="%folder{ApplicationData}\\Obd.log"/></file><layout><conversionPattern value="%date | %thread | %-5level | %logger | %message%newline"/></layout><rollingStyle value="Once"/></appender><appender name="buf"><appender-ref ref="obd"/></appender><logger name="ObdLogger"><level value="Debug"/><appender-ref ref="buf"/></logger></log4net><applicationSettings><setting name="IsLog4NetEnabled"><value>True</value></setting><setting name="Secret"><value>private_value</value></setting></applicationSettings></configuration>'''
HDR="2026-12-20 15:10:01,042 | 7 | DEBUG | ObdLogger | "
TR={"zf-tebs-e":{"maker":"WABCO / ZF","module":"TEBS E"}}


class ConfigTest(unittest.TestCase):
    def test_graph_and_log_metadata(self):
        r=config_probe(CONFIG)
        self.assertTrue(r["enabled_setting"])
        self.assertEqual(r["configured_sources"],[{"file":"Obd.log","folder_hint":"ApplicationData",
                    "layout":"OBD_PIPE","rolling_mode":"Once","logger":"ObdLogger","level":"DEBUG"}])
        self.assertFalse(r["runtime_logging_observed"])
        self.assertNotIn("private_value",json.dumps(r))

    def test_ref_cycle(self):
        with self.assertRaises(ValueError):
            config_probe(CONFIG.replace(b'ref="obd"',b'ref="buf"'))

    def test_duplicate_appender(self):
        with self.assertRaises(ValueError):
            config_probe(CONFIG.replace(b'name="buf"',b'name="obd"'))

    def test_arbitrary_filename_not_published(self):
        r=config_probe(CONFIG.replace(b'Obd.log',b'Private.log'))
        self.assertEqual(r["configured_sources"],[])
        self.assertNotIn("Private.log",str(r))

    def test_dtd_not_read(self):
        with self.assertRaises(ValueError):
            config_probe(b"<!DOCTYPE configuration><configuration/>")

    def test_disabled_setting(self):
        self.assertFalse(config_probe(CONFIG.replace(b">True<",b">False<"))["enabled_setting"])


class LogTest(unittest.TestCase):
    def test_roles_and_direction_as_leads_only(self):
        raw=("\n".join([HDR+"R p1 foo bar 8hdx",HDR+"E p73 aa bb cc",
                          HDR+"TX: *example",HDR+"WABCO TEBS E",
                          HDR+"private_value", "R p1 foo bar 8hdx"])).encode()
        r=probe_log(raw,{"8hdx"},TR)
        self.assertEqual(r["role_markers"],{"R_BODY":1,"E_BODY":1})
        self.assertEqual(r["direction_markers"],{"TX":1})
        self.assertEqual(r["hd_name_leads"],{"8hdx"})
        self.assertEqual(r["trailer_reference_leads"],{"zf-tebs-e"})
        self.assertEqual(r["counts"]["role_and_name_same_line"],1)
        self.assertEqual(r["counts"]["layout_UNCLASSIFIED"],1)
        self.assertNotIn("private_value",str(r))
        self.assertNotIn("*example",str(r))
        self.assertEqual(r["candidate_line_refs"][0]["line"],1)

    def test_no_prefix_or_substring_profile(self):
        r=probe_log((HDR+"x8hdx 8hdx_more 8hdx-variant").encode(),{"8hdx"},TR)
        self.assertFalse(r["hd_name_leads"])

    def test_generic_trailer_without_maker_not_lead(self):
        r=probe_log((HDR+"TEBS E").encode(),{"8hdx"},TR)
        self.assertFalse(r["trailer_reference_leads"])

    def test_rolling_format(self):
        r=probe_log(b"2026-12-20 15:10:01,042 [7] Logger - RX: AA BB CC",{"8hdx"},TR)
        self.assertEqual(r["direction_markers"],{"RX":1})
        self.assertEqual(r["counts"]["layout_ROLLING"],1)

    def test_unknown_format_never_role_or_tx(self):
        r=probe_log(b"R p1 foo bar baz\nTX: AA BB",{"8hdx"},TR)
        self.assertFalse(r["role_markers"])
        self.assertFalse(r["direction_markers"])

    def test_utf16_bom_and_unrecognized_binary(self):
        r=probe_log((HDR+"8hdx").encode("utf-16"),{"8hdx"},TR)
        self.assertEqual(r["hd_name_leads"],{"8hdx"})
        with self.assertRaises(ValueError):
            decode_log(b"a\0b")

    def test_reference_limit(self):
        r=probe_log((HDR+"8hdx\n").encode()*1002,{"8hdx"},TR)
        self.assertTrue(r["truncated_refs"])
        self.assertEqual(len(r["candidate_line_refs"]),1000)
        self.assertEqual(r["counts"]["candidate_lines"],1002)


if __name__=="__main__":
    unittest.main()
