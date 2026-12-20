import hashlib
import unittest
import struct
from dataclasses import replace

from autocom_scan_mdb_inventory import PAGE, Record, digest
from autocom_vehicle_catalog_worklist import (
    Vehicle, parse_vehicle, vehicle_table, check_definition, worklist, lookup_part,
    COLUMNS, COLUMN_TYPES, NAMES_OFFSET, DESCRIPTOR_OFFSET, DESCRIPTOR_SIZE,
)
from test_autocom_scan_active_map import raw_page


def raw_record(row=1,make="Fixture",model="Model",engine="ENG",part="ID-TEST",
               system="Family",power="",volume=2.0,code="00101"):
    fields=[struct.pack("<I",row)]+[v.encode("utf-16le") for v in (make,model,engine,part,system,power)]
    fields+=[struct.pack("<d",volume) if volume is not None else b"",code.encode("utf-16le")]
    offsets=[2]
    for f in fields:
        offsets.append(offsets[-1]+len(f))
    mask=sum(1<<i for i,f in enumerate(fields) if f)
    return struct.pack("<H",9)+b"".join(fields)+struct.pack("<10H",*offsets[::-1])+struct.pack("<HH",9,mask)


def table_definition(count=2):
    out=bytearray(PAGE)
    out[0]=2
    struct.pack_into("<I",out,16,count)
    struct.pack_into("<H",out,45,9)
    out[55:59]=bytes([0])+int(19).to_bytes(3,"little")
    off=NAMES_OFFSET
    for i,(name,typ) in enumerate(zip(COLUMNS,COLUMN_TYPES)):
        start=DESCRIPTOR_OFFSET+i*DESCRIPTOR_SIZE
        out[start]=typ
        struct.pack_into("<H",out,start+5,i)
        b=name.encode("utf-16le")
        struct.pack_into("<H",out,off,len(b))
        out[off+2:off+2+len(b)]=b
        off+=2+len(b)
    return out


def database(rows=None,declared=2,owner=18,map_flag=0):
    if rows is None:
        rows=[raw_record(),raw_record(row=2)]
    header=bytearray(PAGE)
    header[:20]=b"\x00\x01\x00\x00Standard Jet DB\x00"
    struct.pack_into("<I",header,20,1)
    pages=[bytes(PAGE)]*21
    pages[0]=bytes(header)
    pages[18]=bytes(table_definition(declared))
    pages[19]=raw_page([bytes([map_flag])+struct.pack("<I",20)+b"\x01"],0)
    pages[20]=raw_page(rows,owner)
    return b"".join(pages)


def queue_for(*rs):
    g={}
    for r in rs:
        g.setdefault(r.key,[]).append(r)
    return [{"profile_key":digest(k),"protocol":k[0],"sim":k[1],"catalog_system_id":k[2],
             "init_sha256":hashlib.sha256(k[3].encode()).hexdigest(),"init_family":k[3].split("_",1)[0],
             "source_rows":" | ".join(f"{r.section} / {r.row}" for r in v),
             "sections":" | ".join(sorted({r.section for r in v})),
             "catalog_scope":"HD_PREFIX" if v[0].hd else "OTHER_CATALOG",
             "source_membership":"ACTIVE_TABLE_MAP","clear_rows_state":"NO_EXPORT","live_profile_verified":"False"}
            for k,v in g.items()]


class VehicleCatalogTest(unittest.TestCase):
    def fixtures(self):
        a=Record(1,"1","*","AA","fixtureA","001")
        b=Record(2,"1","*","AA","fixtureA","002")
        c=Record(3,"2","SYNTH","BB","fixtureB","003")
        v={1:parse_vehicle(raw_record()),2:parse_vehicle(raw_record(row=2,model="Other"))}
        return v,{r.row:r for r in (a,b,c)},queue_for(a,b,c)

    def test_numeric_and_null_fields(self):
        v=parse_vehicle(raw_record(part="",power="",volume=None))
        self.assertEqual((v.row,v.make,v.model_code),(1,"Fixture","00101"))
        self.assertIsNone(v.volume)
        self.assertEqual(v.part,"")
        self.assertEqual(parse_vehicle(raw_record()).volume,2.0)

    def test_table_active_map_count(self):
        result,meta=vehicle_table(database())
        self.assertEqual(set(result),{1,2})
        self.assertEqual(meta["mapped_pages"],1)

    def test_duplicate_rows_or_invalid_page_owner(self):
        for db in (database(rows=[raw_record(),raw_record()]),database(owner=17),
                   database(declared=3),database(map_flag=1)):
            with self.subTest(),self.assertRaises(ValueError):
                vehicle_table(db)

    def test_definition_drift(self):
        d=table_definition()
        d[DESCRIPTOR_OFFSET]=10
        with self.assertRaises(ValueError):
            check_definition(d)
        d=table_definition()
        d[NAMES_OFFSET+2]=ord("X")
        with self.assertRaises(ValueError):
            check_definition(d)

    def test_record_geometry_and_null_mask_rejected(self):
        r=bytearray(raw_record())
        r[-24]=0
        with self.assertRaises(ValueError):parse_vehicle(r)
        r=bytearray(raw_record())
        r[-2]^=1
        with self.assertRaises(ValueError):parse_vehicle(r)

    def test_invalid_volume_and_model_code(self):
        for kwargs in ({"volume":float("nan")},{"volume":0.0},{"code":"X1200"},{"make":""}):
            with self.subTest(),self.assertRaises(ValueError):parse_vehicle(raw_record(**kwargs))

    def test_cross_section_dedup_and_ambiguous_part(self):
        v,a,q=self.fixtures()
        result=worklist(v,a,q)
        self.assertEqual(result["active_profile_count"],2)
        self.assertEqual(result["active_source_rows"],3)
        self.assertEqual(result["catalog_sections"],3)
        self.assertEqual(result["profiles_in_candidate_sections"],1)
        self.assertEqual(result["part_numbers_multiple_vehicle_contexts"],1)
        self.assertEqual(result["literal_placeholder_profiles"],1)
        self.assertEqual(result["clear_rows_extracted"],0)
        self.assertFalse(result["profile_binding_verified"])

    def test_exact_lookup_no_guessing(self):
        v,a,q=self.fixtures()
        self.assertEqual(len(lookup_part(v,"ID-TEST")),2)
        self.assertEqual(lookup_part(v,"id-test"),[])
        self.assertEqual(lookup_part(v,"ID-TEST "),[])
        self.assertTrue(all(not r["profile_binding_verified"] for r in lookup_part(v,"ID-TEST")))

    def test_literal_match_still_not_binding(self):
        v,a,q=self.fixtures()
        v[1]=replace(v[1],part="AA")
        result=worklist(v,a,q)
        self.assertEqual(result["literal_join_counts"]["part_to_system_id"],1)
        self.assertFalse(result["profile_binding_verified"])

    def test_queue_identity_fields_and_source_membership(self):
        v,a,q=self.fixtures()
        for key,bad in (("sim","99"),("source_rows","001 / 1"),("sections","001"),
                        ("init_family","BAD"),("catalog_scope","HD_PREFIX"),("clear_rows_state","PRESENT"),
                        ("source_membership","PHYSICAL"),("live_profile_verified","True")):
            copies=[x.copy() for x in q]
            copies[0][key]=bad
            with self.subTest(key=key),self.assertRaises(ValueError):worklist(v,a,copies)
        with self.assertRaises(ValueError):worklist(v,a,q[:1])
        with self.assertRaises(ValueError):worklist(v,a,q+[q[0]])

    def test_private_worklist_contains_each_exact_key_once(self):
        v,a,q=self.fixtures()
        normal=worklist(v,a,q)
        self.assertNotIn("profile_worklist",normal)
        result=worklist(v,a,q,True)
        rows=result["profile_worklist"]
        self.assertEqual(len(rows),2)
        self.assertEqual({x["profile_key"] for x in rows},{x["profile_key"] for x in q})
        self.assertEqual(sum(len(x["source_refs"]) for x in rows),3)
        self.assertTrue(all(x["state"]=="NO_EXPORT" and not x["live_authorization"] for x in rows))

    def test_prefix_is_only_candidate(self):
        v,a,q=self.fixtures()
        v[2]=replace(v[2],make="Another")
        r=worklist(v,a,q)
        self.assertEqual(r["sections"][0]["candidate_make_from_model_code_prefix"],["Another","Fixture"])
        self.assertTrue(r["prefix_is_candidate_not_join"])


if __name__=="__main__":
    unittest.main()
