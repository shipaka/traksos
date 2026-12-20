"""Synthetic normalization fixtures only; none are vehicle commands."""
import copy
from pathlib import Path
import tempfile
import unittest

from autocom_hd_er_intake import hd_index, intake, operation, trailer_index, variant_key
from autocom_scan_mdb_inventory import digest

K=("9hdfixture","1","AA","fixture-init")
KEY=digest(K)
OTHER=digest(("9hdfixture","2","AA","fixture-init"))
INDEX={KEY:{("001","1"),("002","2")},OTHER:{("001","3")}}
TRAILERS={"fixture-trailer":{"maker":"Fixture","module":"Synthetic"}}
VARIANT={"part_number":"fixture-part","hardware_revision":"H1","software_revision":"S1","protocol_variant":"fixture-protocol"}
CONTEXT={"transport":"fixture","route":"fixture-route","scope":"fixture-memory",
         "conditions":["fixture condition"],"response_rules":["fixture response"]}


def op(kind="read",selector="fixture-body"):
    p="R" if kind=="read" else "E"
    # Synthetic textual row labels, not real protocol values.
    return {"status":"present","context":copy.deepcopy(CONTEXT),
            "rows":[p+" start-fixture",p+" "+selector,p+" end-fixture"]}


def hd(key=KEY,row="001 / 1",**ops):
    return {"scope":"HD","profile_key":key,"source_row":row,**ops}


def trailer(**ops):
    return {"scope":"TRAILER","module_id":"fixture-trailer","variant":dict(VARIANT),
            "source_ref":"fixture/1",**ops}


def export(*records,src="a"*64):
    return {"schema":2,"source_sha256":src,"records":list(records)}


def anchor_and_queue():
    rows=[dict(group="HD",section=s,row=r,prot=k[0],sim=k[1],systemId=k[2],init=k[3])
          for (s,r,k) in (("001","1",K),("002","2",K),("001","3",("9hdfixture","2","AA","fixture-init")))]
    queued=[dict(profile_key=key,protocol="9hdfixture",sim=sim,catalog_system_id="AA",
                 sections=section,source_rows=refs,clear_rows_state="PROFILE_ROW_SOURCE_UNRESOLVED",
                 live_profile_verified="False") for key,sim,section,refs in
            ((KEY,"1","001 | 002","001 / 1 | 002 / 2"),(OTHER,"2","001","001 / 3"))]
    return rows,queued


class HdErIntakeTest(unittest.TestCase):
    def examine(self,*exports):
        return intake(INDEX,TRAILERS,exports)

    def test_exact_hd_anchor_and_multiple_refs(self):
        a,q=anchor_and_queue()
        self.assertEqual(hd_index(a,q),INDEX)
        q[0]["source_rows"]="001 / 1"
        with self.assertRaises(ValueError):hd_index(a,q)

    def test_passenger_row_rejected(self):
        a,q=anchor_and_queue()
        a[0]["group"]="other"
        with self.assertRaises(ValueError):hd_index(a,q)

    def test_hd_metadata_and_evidence_drift(self):
        for field,value in (("sim","2"),("sections","002"),("clear_rows_state","EXPORTED_ROWS_ONLY"),
                            ("live_profile_verified","True")):
            a,q=anchor_and_queue()
            q[0][field]=value
            with self.subTest(field=field),self.assertRaises(ValueError):hd_index(a,q)

    def test_empty_is_not_unsupported(self):
        x=self.examine()
        self.assertEqual(x["hd_states"],{"read":{"NO_EXPORT":2},"erase":{"NO_EXPORT":2}})
        self.assertFalse(x["live_authorization"])
        self.assertFalse(x["trailer_details"][0]["family_complete"])

    def test_read_only_not_erase(self):
        x=self.examine(export(hd(read=op())))
        self.assertEqual(x["hd_states"]["read"],{"EXPORTED_ROWS_ONLY":1,"NO_EXPORT":1})
        self.assertEqual(x["hd_states"]["erase"],{"NO_EXPORT":2})
        self.assertNotIn("fixture-body",str(x))

    def test_erase_only_not_read(self):
        x=self.examine(export(hd(erase=op("erase"))))
        self.assertEqual(x["hd_states"]["erase"],{"EXPORTED_ROWS_ONLY":1,"NO_EXPORT":1})
        self.assertEqual(x["hd_states"]["read"],{"NO_EXPORT":2})

    def test_independent_explicit_status(self):
        x=self.examine(export(hd(read=op(),erase={"status":"explicitly_unsupported"})))
        self.assertEqual(x["hd_states"]["erase"],{"EXPLICIT_UNSUPPORTED_IN_EXPORT":1,"NO_EXPORT":1})
        x=self.examine(export(hd(read={"status":"unknown"})))
        self.assertEqual(x["hd_states"]["read"],{"NO_EXPORT":1,"UNKNOWN_IN_EXPORT":1})

    def test_reject_wrong_exact_source_reference(self):
        with self.assertRaises(ValueError):
            self.examine(export(hd(KEY,"001 / 3",read=op())))

    def test_boundaries_alone_mixed_or_malformed(self):
        for rows in (["R start-fixture","R end-fixture"],["E fixture-body"],
                     ["R"],["R fixture-body","E fixture-body"],[]):
            v=op()
            v["rows"]=rows
            with self.subTest(rows=rows),self.assertRaises(ValueError):operation(v,"read")

    def test_context_required_and_no_rows_on_unknown(self):
        v=op()
        del v["context"]["response_rules"]
        with self.assertRaises(ValueError):operation(v,"read")
        with self.assertRaises(ValueError):operation({"status":"unknown","rows":["fixture"]},"read")

    def test_conflict_does_not_poison_other_operation(self):
        a=export(hd(read=op(),erase=op("erase")))
        b=export(hd(read=op(selector="different-fixture")),src="b"*64)
        x=self.examine(a,b)
        self.assertEqual(x["hd_states"]["read"],{"CONFLICT":1,"NO_EXPORT":1})
        self.assertEqual(x["hd_states"]["erase"],{"EXPORTED_ROWS_ONLY":1,"NO_EXPORT":1})

    def test_special_erase_branch_kept_separate(self):
        v=op("erase",selector="p73")
        v["rows"].insert(-1,"E fixture-other")
        result=self.examine(export(hd(erase=v)))
        item=next(i["erase"] for i in result["hd_details"] if i["profile_key"]==KEY)
        self.assertEqual(item["first_erase_selector"],"P73")
        self.assertTrue(item["mixed_erase_selectors"])
        self.assertFalse(item["live_authorization"])

    def test_equal_bodies_differ_in_full_context(self):
        a=op()
        b=op()
        b["context"]["route"]="other fixture route"
        x=self.examine(export(hd(read=a),hd(OTHER,"001 / 3",read=b)))
        self.assertEqual(x["hd_procedure_equality"]["read"]["equal_body_group_sizes"],[2])
        self.assertEqual(x["hd_procedure_equality"]["read"]["equal_complete_context_group_sizes"],[])
        self.assertTrue(x["same_rows_are_not_interchangeability"])

    def test_order_changes_full_fingerprint(self):
        a=op()
        b=op()
        b["rows"].reverse()
        self.assertEqual(operation(a,"read")[1],operation(b,"read")[1])
        self.assertNotEqual(operation(a,"read")[2],operation(b,"read")[2])

    def test_duplicate_source_or_record_fails(self):
        a=export(hd(read=op()))
        with self.assertRaises(ValueError):self.examine(a,a)
        with self.assertRaises(ValueError):self.examine(export(hd(read=op()),hd(read=op())))

    def test_trailer_not_hd_and_revision_separated(self):
        a=trailer(read=op())
        b=trailer(erase=op("erase"))
        b["variant"]["hardware_revision"]="H2"
        x=self.examine(export(a,b))
        self.assertEqual(x["trailer_exact_variants"],2)
        self.assertEqual(x["trailer_variant_states"]["read"],{"EXPORTED_ROWS_ONLY":1,"NO_EXPORT":1})
        self.assertEqual(x["trailer_variant_states"]["erase"],{"EXPORTED_ROWS_ONLY":1,"NO_EXPORT":1})
        self.assertEqual(x["hd_states"]["read"],{"NO_EXPORT":2})
        self.assertFalse(x["trailer_details"][0]["family_complete"])

    def test_trailer_variant_requires_exact_identity(self):
        bad=dict(VARIANT,software_revision="unknown")
        with self.assertRaises(ValueError):variant_key(bad)
        r=trailer(read=op())
        r["module_id"]="unlisted"
        with self.assertRaises(ValueError):self.examine(export(r))

    def test_wrong_scope_rejected(self):
        r=hd(read=op())
        r["scope"]="PASSENGER"
        with self.assertRaises(ValueError):self.examine(export(r))

    def test_trailer_matrix_schema_and_status(self):
        header="id\tmaker\tmodule\tlinked_display_editions\tlive_autocom\n"
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"matrix.tsv"
            p.write_text(header+"fixture-trailer\tFixture\tSynthetic\tnot_linked\tnot_verified\n")
            self.assertEqual(trailer_index(p),TRAILERS)
            p.write_text(header+"fixture-trailer\tFixture\tSynthetic\tnot_linked\tverified\n")
            with self.assertRaises(ValueError):trailer_index(p)


if __name__=="__main__":
    unittest.main()
