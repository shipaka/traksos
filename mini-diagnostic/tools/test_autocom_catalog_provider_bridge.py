import struct
import unittest

from autocom_catalog_provider_bridge import Tables, summarize


def fixture(param_sequence=(1, 2), scope=(1 << 2) | 2, method_first=1):
    """Synthetic CLR table shapes; no vendor data or runnable assembly."""
    strs = bytearray(b"\0")
    def st(s):
        i = len(strs)
        strs.extend(s.encode()+b"\0")
        return i
    name, version_ref, ns, typ, arg1, arg2 = map(st, (
        "Fixture", "Dependency", "Fixture.Namespace", "Type", "first", "second"))
    tables = {
        1:struct.pack("<HHH",scope,typ,ns),
        6:struct.pack("<IHHHHH",0,0,0,0,0,method_first),
        8:b"".join(struct.pack("<HHH",0,seq,n) for seq,n in zip(param_sequence,(arg1,arg2))),
        32:struct.pack("<IHHHHIHHH",0,1,2,3,4,0,0,name,0),
        35:struct.pack("<HHHHIHHHH",5,6,7,8,0,0,version_ref,0,0),
    }
    valid = sum(1 << i for i in tables)
    sizes = {i:1 for i in tables}
    sizes[8]=2
    table = struct.pack("<IBBBBQQ",0,2,0,0,1,valid,0)
    table += b"".join(struct.pack("<I",sizes[i]) for i in sorted(tables))
    table += b"".join(tables[i] for i in sorted(tables))
    return {"#~":table,"#Strings":bytes(strs)}


def identity(name="Dependency",version="5.6.7.8",culture=""):
    return {"name":name,"version":version,"culture":culture}


def row(name, version, refs=(), sha="x", culture=""):
    return {"status":"PARSED","identity":identity(name,version,culture),
            "references":list(refs),"sha256":sha}


class BridgeTest(unittest.TestCase):
    def test_exact_identity_version_and_scope(self):
        tables = Tables(fixture())
        self.assertEqual(tables.identity(32,1),identity("Fixture","1.2.3.4"))
        self.assertEqual(tables.identity(35,1),identity())
        self.assertEqual(tables.direct_type_scopes(),{1:["Fixture.Namespace.Type"]})

    def test_parameter_metadata_order(self):
        self.assertEqual(Tables(fixture((2,1))).params(1),
                         [{"sequence":1,"name":"second"},{"sequence":2,"name":"first"}])

    def test_duplicate_parameter_rejected(self):
        with self.assertRaises(ValueError):
            Tables(fixture((1,1))).params(1)

    def test_return_sequence_not_parameter(self):
        self.assertEqual(Tables(fixture((0,1))).params(1),[{"sequence":1,"name":"second"}])

    def test_invalid_paramlist_rejected(self):
        with self.assertRaises(ValueError):
            Tables(fixture(method_first=2))

    def test_invalid_scope_rejected(self):
        with self.assertRaises(ValueError):
            Tables(fixture(scope=(2<<2)|2)).direct_type_scopes()

    def test_nested_type_not_guessed(self):
        self.assertEqual(Tables(fixture(scope=(1<<2)|3)).direct_type_scopes(),{})

    def test_truncated_table_rejected(self):
        h=fixture()
        h["#~"]=h["#~"][:-1]
        with self.assertRaises(ValueError):
            Tables(h)

    def test_out_of_bounds_row_rejected(self):
        with self.assertRaises(ValueError):
            Tables(fixture()).identity(35,2)

    def test_reference_name_version_culture_match(self):
        result=summarize([row("First","1.0.0.0",[identity()]),
                          row("dependency","5.6.7.8",sha="y")])
        ref=result["images"][0]["references"][0]
        self.assertEqual(ref["presence"],"NAME_VERSION_CULTURE_MATCH")
        self.assertEqual(ref["matching_file_sha256"],["y"])
        self.assertFalse(result["live_authorization"])
        self.assertEqual(result["oem_profile_bindings"],0)

    def test_multiple_candidates_not_merged(self):
        r=summarize([row("First","1.0.0.0",[identity()]),row("Dependency","5.6.7.8",sha="y"),
                     row("Dependency","5.6.7.8",sha="z")])
        self.assertEqual(r["images"][0]["references"][0]["presence"],
                         "MULTIPLE_NAME_VERSION_CULTURE_MATCHES")

    def test_wrong_version_or_culture_not_match(self):
        for other in (row("Dependency","1.0.0.0"),row("Dependency","5.6.7.8",culture="fi-FI")):
            r=summarize([row("First","1.0.0.0",[identity()]),other])
            self.assertEqual(r["images"][0]["references"][0]["presence"],
                             "NAME_PRESENT_DIFFERENT_VERSION_OR_CULTURE")

    def test_unparsed_not_counted_as_missing_proof(self):
        r=summarize([row("First","1.0.0.0",[identity()]),{"status":"UNPARSED","files":["Dependency.dll"]}])
        self.assertEqual(r["unparsed_unique_images"],1)
        self.assertEqual(r["images"][0]["references"][0]["presence"],"NOT_FOUND_IN_PARSED_INPUTS")


if __name__=="__main__":
    unittest.main()
