import struct
import unittest
from autocom_clear_provider_contract import Links,audit,body_kind,is_named


def image(*,bad_interface=False,bad_member=False,invalid_call=False,interface_owner=False):
    ns="CommonSoftware.Core.Contracts"
    method="GetOBDProtocolData"
    strings=b"\0"+b"Host\0HostNs\0IProtocolProvider\0"+ns.encode()+b"\0"+method.encode()+b"\0call\0"
    idx=lambda s:strings.index(s.encode())
    counts={1:1,2:1,6:2,9:1,10:1}
    valid=sum(1<<n for n in counts)
    table=struct.pack("<IBBBBQQ",0,2,0,0,1,valid,0)
    table+=b"".join(struct.pack("<I",n) for n in counts.values())
    table+=struct.pack("<3H",0,idx("IProtocolProvider"),idx(ns))
    table+=struct.pack("<I5H",0x20 if interface_owner else 0,idx("Host"),idx("HostNs"),0,1,1)
    for name in (method,"call"):
        table+=struct.pack("<I5H",0,0,0,idx(name),0,1)
    table+=struct.pack("<2H",1,9 if bad_interface else 5)
    table+=struct.pack("<3H",17 if bad_member else 9,idx(method),0)
    class Fixture:
        heaps={"#~":table,"#Strings":strings}
        types=[("HostNs.Host",1,1)]
        fields={}
        methods={1:("HostNs.Host",method,1),2:("HostNs.Host","call",2)}
        def code(self,rva):
            if rva==1:return b"\x14\x2a"
            return b"\x6f"+struct.pack("<I",0x0a000002 if invalid_call else 0x0a000001)+b"\x2a"
    return Fixture()


class ProviderContractTest(unittest.TestCase):
    def test_distinguish_null_throw_bodyless_and_nontrivial(self):
        self.assertEqual(body_kind(None),"NO_BODY")
        self.assertEqual(body_kind(b"\x14\x2a"),"RETURNS_NULL")
        self.assertEqual(body_kind(b"\x14\x7a"),"THROWS_NULL")
        self.assertEqual(body_kind(b"\x2a"),"RETURN_ONLY")
        self.assertEqual(body_kind(b"\x00\x14\x2a"),"OTHER_BODY")

    def test_exact_method_names_and_explicit_interface_suffix(self):
        self.assertTrue(is_named("X.GetOBDProtocolData"))
        self.assertFalse(is_named("GetOBDProtocolDataX"))

    def test_interface_impl_and_memberref_call(self):
        r=audit(image())
        self.assertEqual(r["declared_implementers"],[("HostNs.Host","CommonSoftware.Core.Contracts.IProtocolProvider","CLASS")])
        self.assertEqual(r["named_methods"][0]["body"],"RETURNS_NULL")
        self.assertTrue(r["named_methods"][0]["implements_contract"])
        self.assertEqual(r["contract_calls"],[("HostNs.Host.call","CommonSoftware.Core.Contracts.IProtocolProvider.GetOBDProtocolData","MemberRef")])
        self.assertEqual(r["clear_rows_extracted"],0)

    def test_interface_inheritance_not_concrete_implementation(self):
        self.assertEqual(audit(image(interface_owner=True))["declared_implementers"][0][2],"INTERFACE")

    def test_invalid_coded_tokens(self):
        for args in ({"bad_interface":True},{"bad_member":True}):
            with self.subTest(args=args), self.assertRaises(ValueError):
                Links(image(**args))

    def test_cache_access_only_resolved_field(self):
        f=image()
        f.fields={1:("System","obdProtocolData")}
        f.code=lambda rva: b"\x7b"+struct.pack("<I",0x04000001)+b"\x2a" if rva==2 else b"\x14\x2a"
        r=audit(f)
        self.assertEqual(r["cache_field_access"],[("HostNs.Host.call","System.obdProtocolData","read")])

    def test_bad_call_no_partial_positive_link(self):
        r=audit(image(invalid_call=True))
        self.assertEqual(r["contract_calls"],[])
        self.assertEqual(r["unparsed_bodies"],1)


if __name__=="__main__":
    unittest.main()
