import gzip
import io
import json
import struct
import unittest
import warnings
import zipfile
import zlib

from autocom_protocol_resource_catalog import (
    LargeMetadata, config_metadata, resource_bytes, scan_zip, text_roles, u7,
)


def pack(*values):
    return struct.pack("<"+"I"*len(values),*values)


def resource(items,typ=32):
    data=bytearray()
    names=bytearray()
    positions=[]
    for name,value in items:
        rawname=name.encode("utf-16le")
        positions.append(len(names))
        names.extend(bytes([len(rawname)])+rawname+pack(len(data)))
        data.extend(bytes([typ])+pack(len(value))+value)
    header=pack(0xbeefcace,1,0,2,len(items),0)
    header+=b"\0"*((-len(header))%8)
    header+=pack(*([0]*len(items)))+pack(*positions)
    return header+pack(len(header)+4+len(names))+names+data


def archive(items):
    b=io.BytesIO()
    with zipfile.ZipFile(b,"w") as z:
        for name, payload in items:
            z.writestr(name,payload)
    return b.getvalue()


class StandardResources(unittest.TestCase):
    def test_resource_arrays(self):
        self.assertEqual(resource_bytes(resource([("OBD",b"123"),("DTC",b"456")])),
                         {"OBD":b"123","DTC":b"456"})

    def test_custom_resource_type_refused(self):
        with self.assertRaises(ValueError):
            resource_bytes(resource([("R",b"123")],typ=64))

    def test_duplicate_name_refused(self):
        with self.assertRaises(ValueError):
            resource_bytes(resource([("R",b"123"),("R",b"456")]))

    def test_truncated_array_refused(self):
        with self.assertRaises(ValueError):
            resource_bytes(resource([("R",b"123")])[:-1])

    def test_outside_data_offset_refused(self):
        r=bytearray(resource([("R",b"123")]))
        struct.pack_into("<I",r,32,0xffffffff)
        with self.assertRaises(ValueError):
            resource_bytes(r)

    def test_custom_type_table_refused(self):
        r=bytearray(resource([("R",b"123")]))
        struct.pack_into("<I",r,20,1)
        with self.assertRaises(ValueError):
            resource_bytes(r)

    def test_noncanonical_7bit(self):
        for raw in (b"\x80\x00",b"\x80",b"\xff\xff\xff\xff\x08"):
            with self.subTest(raw=raw),self.assertRaises(ValueError):
                u7(raw,0,len(raw))

    def test_non_pe_refused(self):
        with self.assertRaises(ValueError):
            LargeMetadata(b"not an executable")


class ZipAudit(unittest.TestCase):
    def test_only_plain_leads_and_no_payload(self):
        name="8hdexample"
        crc=format(zlib.crc32(name.encode()),"X")
        body=archive([(name,b"R p1 test aa bb\n"),(crc,b"\x00\xff"*16),
                      ("42",b" "+name.encode()+b" "),("43",b"\x1f\x8b"+b"foo")])
        r=scan_zip(body,{name})
        self.assertEqual(r["counts"]["inspected"],4)
        self.assertEqual(r["counts"]["plain_text"],2)
        self.assertEqual(r["row_markers"],{"R_BODY":1})
        self.assertEqual(r["counts"]["invalid_gzip_signature"],1)
        self.assertEqual(r["literal_name_leads"],1)
        self.assertEqual(r["exact_member_name_leads"],1)
        self.assertEqual(r["direct_crc32_name_leads"],1)
        self.assertEqual(r.pop("profile_matches"),{name})
        self.assertNotIn("test aa bb",json.dumps(r))

    def test_valid_gzip_is_not_read_proof(self):
        r=scan_zip(archive([("1",gzip.compress(b"R p1 foo bar baz"))]),{"8hdexample"})
        self.assertEqual(r["counts"]["valid_gzip_members"],1)
        self.assertEqual(r["row_markers"],{})

    def test_traversal_refused(self):
        for name in ("../private","/absolute","bad\\name","x:y"):
            with self.subTest(name=name),self.assertRaises(ValueError):
                scan_zip(archive([(name,b"test")]),{"8hdexample"})

    def test_duplicate_zip_refused(self):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            body=archive([("foo",b"a"),("foo",b"b")])
        with self.assertRaises(ValueError):
            scan_zip(body,{"8hdexample"})

    def test_utf16_marker_lead(self):
        self.assertEqual(text_roles("E p73 aa bb cc".encode("utf-16le")),(True,{"E_BODY":1}))

    def test_binary_not_text(self):
        self.assertEqual(text_roles(b"\x00\x01\xff\x00"),(False,{}))

    def test_config_aggregates_without_secret(self):
        r=config_metadata(b'<configuration><applicationSettings><secret value="private"/></applicationSettings>'
                          b'<runtime xmlns="urn:schemas-microsoft-com:asm.v1"><assemblyIdentity name="Example"/></runtime>'
                          b'</configuration>')
        self.assertEqual(r["sections"],["applicationSettings"])
        self.assertEqual(r["binding_assembly_names"],["Example"])
        self.assertNotIn("private",json.dumps(r))

    def test_dtd_refused(self):
        with self.assertRaises(ValueError):
            config_metadata(b'<!DOCTYPE configuration><configuration/>')
