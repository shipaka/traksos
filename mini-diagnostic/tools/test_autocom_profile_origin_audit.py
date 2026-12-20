import struct
import unittest
from autocom_profile_origin_audit import CONTAINER,origin,operands


def tok(op,kind,rid):
    return bytes([op])+struct.pack("<I",(kind<<24)|rid)


class FakeImage:
    types=[("test",1,1)]
    fields={1:(CONTAINER,"e_cmds"),2:(CONTAINER,"r_cmds"),3:("Other","e_cmds")}
    methods={
        1:(CONTAINER,".ctor",1),
        2:("autocom.applicationservices.SessionContext","setOBDProtocol",2),
        3:(CONTAINER,"getEraseFaultCodeCmds",3),
        4:("autocom.temp.externals.ProtocolSource","getProtocolData",0),
        5:("Diagnostic.AdpCallbacks","getProtocolData",5),
        6:("Unrelated","bad",6),
    }
    def code(self,rva):
        return {
            1:tok(0x7d,4,1)+tok(0x7d,4,2)+b"\x2a",
            2:tok(0x73,6,1)+tok(0x28,6,4)+b"\x2a",
            3:tok(0x7b,4,1)+tok(0x7c,4,2)+tok(0x7b,4,3)+b"\x2a",
            5:b"\x14\x2a",
            # A malformed tail invalidates every earlier reference in this body.
            6:tok(0x7d,4,1)+b"\x28",
        }[rva]


class OriginTest(unittest.TestCase):
    def test_reads_writes_and_address_references_distinct(self):
        r=origin(FakeImage())
        self.assertIn((CONTAINER+"..ctor","e_cmds","write"),r["field_access"])
        self.assertIn((CONTAINER+".getEraseFaultCodeCmds","e_cmds","read"),r["field_access"])
        self.assertIn((CONTAINER+".getEraseFaultCodeCmds","r_cmds","address"),r["field_access"])
        self.assertFalse(any("Unrelated" in x[0] for x in r["field_access"]))
        self.assertEqual(r["parsed_bodies"],4)

    def test_newobj_is_a_construction_reference_not_a_call(self):
        r=origin(FakeImage())
        self.assertEqual(r["container_constructor_references"],[
            ("autocom.applicationservices.SessionContext.setOBDProtocol",CONTAINER+"..ctor")])
        self.assertIn(("autocom.applicationservices.SessionContext.setOBDProtocol",
            CONTAINER+"..ctor","construct"),r["selected_loader_references"])

    def test_bodyless_provider_distinguished_from_short_callback(self):
        r=origin(FakeImage())
        self.assertEqual(r["provider_declarations"],[
            {"method":"Diagnostic.AdpCallbacks.getProtocolData","body_present":True,"body_size":2},
            {"method":"autocom.temp.externals.ProtocolSource.getProtocolData","body_present":False,"body_size":None},
        ])
        self.assertFalse(r["command_contents_extracted"])
        self.assertFalse(r["live_authorization"])

    def test_generic_j1939_reference_kept_separate_from_oem_rows(self):
        class Generic:
            types=[("test",1,1)]
            fields={1:("wow_group.j1939.structures.enums.J1939PGN","__<>DM11")}
            methods={1:("wow_group.eobd.BasicEOBDDevice","clearDiagnosticInformation_J1939",1),
                     2:("wow_group.eobd.BasicEOBDDevice","servicePGN",2)}
            def code(self,rva):
                return tok(0x7e,4,1)+tok(0x28,6,2)+b"\x2a" if rva==1 else b"\x2a"
        r=origin(Generic())
        self.assertEqual(len(r["generic_clear_method_references"]),1)
        self.assertIn("__<>DM11",r["generic_clear_field_references"][0][1])
        self.assertEqual(r["field_access"],[])
        self.assertFalse(r["live_authorization"])

    def test_unrelated_operand_not_interpreted_as_constructor(self):
        code=tok(0x72,6,0x173)+b"\x2a"
        self.assertEqual(list(operands(code)),[(0x72,0x06000173)])

    def test_invalid_switch_and_opcode_rejected(self):
        for code in (b"\x45\xff\xff\xff\xff",b"\xfe",b"\x24",b"\x7d\x04"):
            with self.assertRaises(ValueError):list(operands(code))


if __name__=="__main__":
    unittest.main()
