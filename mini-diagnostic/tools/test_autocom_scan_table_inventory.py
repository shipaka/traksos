import struct
import unittest

from autocom_scan_table_inventory import columns, table_object, inventory, OBJECTS_COLUMNS
from test_autocom_scan_active_map import raw_page, PAGE
from test_autocom_scan_mdb_inventory import db


def definition(names, declared, slot, map_page=1):
    p=bytearray(PAGE)
    p[0]=2
    struct.pack_into("<I",p,16,declared)
    struct.pack_into("<H",p,45,len(names))
    p[55:59]=bytes([slot])+map_page.to_bytes(3,"little")
    pos=63+25*len(names)
    for i,name in enumerate(names):
        p[63+i*25]=10
        struct.pack_into("<H",p,63+i*25+5,i)
        b=name.encode("utf-16le")
        struct.pack_into("<H",p,pos,len(b))
        pos+=2
        p[pos:pos+len(b)]=b
        pos+=len(b)
    return bytes(p)


def obj(rid,name,typ=1):
    b=bytearray(32)
    struct.pack_into("<H",b,0,17)
    struct.pack_into("<I",b,2,rid)
    struct.pack_into("<H",b,10,typ)
    b.extend(name.encode("utf-16le"))
    end=len(b)
    # First variable field = name; other fields empty.
    b.extend(struct.pack("<12H",*[end]*11,32))
    b.extend(struct.pack("<H",11))
    b.extend(b"\xff\0\0")
    return bytes(b)


def bitmap(indices):
    result=bytearray(6)
    struct.pack_into("<I",result,1,0)
    for i in indices:
        result[5]|=1<<i
    return bytes(result)


def fixture(*,objects=None,declared=1,map_indices=None,owner=3,columns2=("Name","ID")):
    objects=[obj(2,"MSysObjects"),obj(3,"ScanIsiIdentifier")] if objects is None else objects
    indices=([5] if declared else []) if map_indices is None else map_indices
    return db(raw_page([bitmap([4]),bitmap(indices)]),
              definition(OBJECTS_COLUMNS,len(objects),0),
              definition(columns2,declared,1),
              raw_page(objects,2),
              raw_page([b"ordinary payload not published"],owner))


class TableInventoryTest(unittest.TestCase):
    def test_inventory(self):
        r=inventory(fixture())
        self.assertEqual((r["system_tables"],r["user_tables"]),(1,1))
        self.assertEqual(r["tables"][1]["active_slots"],1)
        self.assertEqual(r["tables"][1]["columns"],["Name","ID"])
        self.assertNotIn("ordinary payload",str(r))
        self.assertEqual(r["procedure_rows_verified"],0)
        self.assertFalse(r["live_authorization"])

    def test_non_table_object_ignored(self):
        r=inventory(fixture(objects=[obj(2,"MSysObjects"),obj(3,"ScanIsiIdentifier"),obj(9,"Other",2)]))
        self.assertEqual(r["table_objects"],2)

    def test_actual_empty_map(self):
        r=inventory(fixture(declared=0))
        self.assertEqual(r["tables"][1]["active_slots"],0)
        self.assertEqual(r["tables"][1]["mapped_pages"],0)

    def test_empty_map_contradicts_nonempty(self):
        with self.assertRaises(ValueError):
            inventory(fixture(declared=0,map_indices=[5]))

    def test_row_count_mismatch(self):
        with self.assertRaises(ValueError):
            inventory(fixture(declared=2))

    def test_bad_owner(self):
        with self.assertRaises(ValueError):
            inventory(fixture(owner=2))

    def test_missing_table_object(self):
        with self.assertRaises(ValueError):
            inventory(fixture(objects=[obj(2,"MSysObjects")]))

    def test_duplicate_table_objects(self):
        with self.assertRaises(ValueError):
            inventory(fixture(objects=[obj(2,"MSysObjects"),obj(3,"ScanIsiIdentifier"),obj(3,"Other")]))

    def test_duplicate_column(self):
        with self.assertRaises(ValueError):
            inventory(fixture(columns2=("Name","name")))

    def test_bad_column_metadata(self):
        t=bytearray(definition(("Name","ID"),1,0))
        struct.pack_into("<H",t,63+25+5,0)
        with self.assertRaises(ValueError):
            columns(t)

    def test_malformed_object_offsets(self):
        b=bytearray(obj(3,"ScanIsiIdentifier"))
        struct.pack_into("<H",b,len(b)-7,31)
        with self.assertRaises(ValueError):
            table_object(b)

    def test_wrong_format(self):
        with self.assertRaises(ValueError):
            inventory(b"wrong")


if __name__=="__main__":
    unittest.main()
