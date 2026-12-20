import struct
import tempfile
from pathlib import Path
import unittest
from autocom_clear_source_inventory import encoded_names,inspect_db,read_pcap,compare_text


def pcap_packet(data,stamp=1000000,dev=9,ep=2):
    hdr=bytearray(27);struct.pack_into('<H',hdr,0,27);struct.pack_into('<HHBB',hdr,17,1,dev,ep,3)
    body=bytes(hdr)+data
    return struct.pack('<4I',stamp//1000000,stamp%1000000,len(body),len(body))+body


def pcap(*packets):return bytes.fromhex('d4c3b2a1')+b'\0'*16+struct.pack('<I',249)+b''.join(packets)


def text_frame(n=1,t='0.000000',source='host',destination='1.9.2',data='abcd',size=29,epoch=None):
    result=f'No. Time Source Destination Protocol Length Info\n {n} {t} {source} {destination} USB {size} URB_BULK out\n\nFrame {n}: {size} bytes on wire ({size*8} bits), {size} bytes captured ({size*8} bits)\n'
    if epoch is not None:result+=f'    Epoch Time: {epoch} seconds\n'
    if data is not None:result+=f'Leftover Capture Data: {data}\n'
    return result


class SourceInventoryTest(unittest.TestCase):
    def test_literal_not_token(self):
        names={'9hdtest','9hdtest_long'}
        lit,exact=encoded_names(b'suffix9hdtest_long\0 9hdtest ',names,'ascii')
        self.assertEqual(lit,names);self.assertEqual(exact,{'9hdtest'})
    def test_wide_tokens(self):
        names={'9hdtest'}
        self.assertEqual(encoded_names(' 9hdtest '.encode('utf-16le'),names,'utf-16le'),(names,names))
    def test_db_hit_never_extracts_rows(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'db';p.write_bytes(b'9hdtest\x00 e_cmds')
            r=inspect_db(p,[{'prot':'9hdtest'},{'prot':'9hdtest'}])
            self.assertEqual(r['search']['ascii']['source_rows_with_literal_name'],2);self.assertEqual(r['search']['ascii']['markers'],['e_cmds']);self.assertEqual(r['clear_rows_extracted'],0)
    def test_matching_payload_and_stamp(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'cap';p.write_bytes(pcap(pcap_packet(b'\xab\xcd')));t=Path(d)/'text';t.write_text(text_frame(epoch='1.000000'))
            r=compare_text(t,read_pcap(p));self.assertTrue(r['displayed_vci_subset_matches']);self.assertFalse(r['independent_capture_evidence'])
    def test_bad_payload_direction_time(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'cap';p.write_bytes(pcap(pcap_packet(b'\xab\xcd')));t=Path(d)/'text'
            for kwargs in ({'data':'aaaa'},{'source':'1.9.2','destination':'host'},{'t':'0.100000'},{'epoch':'2.000000'}):
                t.write_text(text_frame(**kwargs));self.assertFalse(compare_text(t,read_pcap(p))['metadata_subset_matches'])
    def test_metadata_only_distinguished(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'cap';p.write_bytes(pcap(pcap_packet(b'\xab\xcd')));t=Path(d)/'text';t.write_text(text_frame(data=None))
            r=compare_text(t,read_pcap(p));self.assertTrue(r['metadata_subset_matches']);self.assertFalse(r['displayed_vci_subset_matches']);self.assertEqual(r['counts']['vci_payload_not_displayed'],1)
    def test_duplicate_frame_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'cap';p.write_bytes(pcap(pcap_packet(b'\xab\xcd')));t=Path(d)/'text';t.write_text(text_frame()+text_frame())
            self.assertFalse(compare_text(t,read_pcap(p))['metadata_subset_matches'])
    def test_truncated_pcap_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'cap';p.write_bytes(pcap(pcap_packet(b'\xab\xcd'))[:-1])
            with self.assertRaises(ValueError):read_pcap(p)

if __name__=='__main__':unittest.main()
