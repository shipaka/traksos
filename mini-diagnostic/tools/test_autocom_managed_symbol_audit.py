import struct
import unittest
from autocom_managed_symbol_audit import ManagedImage,il_local_calls,il_local_references

def token(op,value):
    return bytes([op])+struct.pack("<I",value)

def metadata(method_start=1,field_start=1):
    strings=b"\0TestType\0Sample\0eraseDTCFromEcu\0e_cmds\0"
    idx=lambda s: strings.index(s.encode())
    valid=(1<<2)|(1<<4)|(1<<6)
    table=struct.pack("<IBBBBQQIII",0,2,0,0,1,valid,0,1,1,1)
    table+=struct.pack("<I5H",0,idx("TestType"),idx("Sample"),0,field_start,method_start)
    table+=struct.pack("<3H",0,idx("e_cmds"),0)
    table+=struct.pack("<I5H",0,0,0,idx("eraseDTCFromEcu"),0,1)
    root=b"BSJB"+struct.pack("<HHII",1,1,0,4)+b"v1\0\0"+struct.pack("<HH",0,2)
    header_length=len(root)+12+20
    root+=struct.pack("<II",header_length,len(table))+b"#~\0\0"
    root+=struct.pack("<II",header_length+len(table),len(strings))+b"#Strings\0\0\0\0"
    return root+table+strings

class ManagedSymbolAuditTest(unittest.TestCase):
    def test_only_local_calls_and_field_access_not_member_refs(self):
        code=token(0x28,0x06000017)+token(0x6f,0x0a000002)+token(0x7b,0x04000005)+b"\x2a"
        self.assertEqual(il_local_references(code),({23},{5}))

    def test_call_bytes_inside_operands_are_not_instructions(self):
        code=token(0x72,0x06000128)+b"\x21"+b"\x28\x01\x00\x00\x06\x00\x00\x00"+b"\x2a"
        self.assertEqual(il_local_calls(code),set())

    def test_switch_skips_branch_table_and_call_remains_visible(self):
        code=b"\x45"+struct.pack("<III",2,0x06000028,0x0400007b)+token(0x28,0x06000003)
        self.assertEqual(il_local_calls(code),{3})

    def test_two_byte_opcode_operand_not_confused_as_call(self):
        self.assertEqual(il_local_calls(b"\xfe\x06"+struct.pack("<I",0x06000028)+b"\x2a"),set())

    def test_malformed_il_rejected(self):
        for code in (b"\xfe",b"\x28\x01",b"\x45\xff\xff\xff\xff",b"\x24"):
            with self.assertRaises(ValueError):
                il_local_calls(code)

    def test_metadata_resolves_method_and_field_to_declaring_type(self):
        m,f,t=ManagedImage.parse_metadata(metadata())
        self.assertEqual(m,{1:("Sample.TestType","eraseDTCFromEcu",0)})
        self.assertEqual(f,{1:("Sample.TestType","e_cmds")})
        self.assertEqual(t,[("Sample.TestType",1,1)])

    def test_invalid_method_and_field_ranges_rejected(self):
        for b in (metadata(method_start=2),metadata(field_start=0),metadata()[:-12]):
            with self.assertRaises(ValueError):
                ManagedImage.parse_metadata(b)

    def test_reject_invalid_images(self):
        for data in (b"",b"Not_PE",b"MZ",b"MZ"+b"\0"*100):
            with self.assertRaises(ValueError):
                ManagedImage(data)

if __name__=="__main__":
    unittest.main()
