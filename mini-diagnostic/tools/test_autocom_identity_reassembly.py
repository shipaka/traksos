import unittest
from autocom_identity_reassembly import j1587_sections,j1939_bam

def section(mid,target,index,last,data,total=None):
    body=bytes([target,last*16+index])+ (bytes([total]) if total is not None else b"")+data
    raw=bytes([mid,192,len(body)])+body
    return raw+bytes([-sum(raw)%256])

def sections(data,target=243):
    chunks=[data[:14],data[14:29],data[29:]]
    return [section(128,target,i,2,c,len(data) if i==0 else None) for i,c in enumerate(chunks)]

def bam(data,pgn=65242):
    n=(len(data)+6)//7
    return [(0x1CECFF04,bytes([32])+len(data).to_bytes(2,"little")+bytes([n,255])+pgn.to_bytes(3,"little"))]+[
        (0x1CEBFF04,bytes([i+1])+data[7*i:7*i+7].ljust(7,b"\xff")) for i in range(n)]

class IdentityReassemblyTest(unittest.TestCase):
    def test_j1587_component_33_bytes(self):
        data=b"\x81MAKE1*"+b"M"*10+b"*"+b"S"*15
        self.assertEqual(len(data),33)
        r=j1587_sections(sections(data))
        self.assertEqual(r["state"],"COMPONENT_CANDIDATE")
        self.assertTrue(r["described_mid_differs"])
        self.assertFalse(r["identity_verified"])

    def test_j1587_software_and_guards(self):
        f=sections(b"A"*16+b"*"+b"B"*16,234)
        self.assertEqual(j1587_sections(f)["fields"],2)
        self.assertEqual(j1587_sections([f[0],f[2],f[1]])["state"],"SECTION_ORDER")
        self.assertEqual(j1587_sections(f[:2])["state"],"SECTION_ORDER")
        changed=bytearray(f[1]); changed[0]=129; changed[-1]=(-sum(changed[:-1]))%256
        self.assertEqual(j1587_sections([f[0],bytes(changed),f[2]])["state"],"MIXED_TRANSFER")
        self.assertEqual(j1587_sections([f[0],f[1],f[2][:-1]+bytes([f[2][-1]^1])])["state"],"CHECKSUM_ERROR")

    def test_j1939_documented_shape(self):
        data=b"\x02Version 3.04*2021/04/08*"
        r=j1939_bam(bam(data))
        self.assertEqual(r["state"],"SOFTWARE_CANDIDATE")
        self.assertEqual((r["bytes_count"],r["packets"],r["fields"]),(25,4,2))
        self.assertFalse(r["live_read_allowed"])

    def test_bam_rejects_missing_mixed_and_reordered(self):
        f=bam(b"\x02Version 3.04*2021/04/08*")
        self.assertEqual(j1939_bam(f[:-1])["state"],"PACKET_COUNT_OR_LENGTH")
        self.assertEqual(j1939_bam([f[0],f[2],f[1],*f[3:]])["state"],"PACKET_ORDER")
        self.assertEqual(j1939_bam([f[0],(0x1CEBFF05,f[1][1]),*f[2:]])["state"],"MIXED_TRANSFER")

    def test_bam_padding_and_unsupported(self):
        f=bam(b"\x02Version 3.04*2021/04/08*")
        f[-1]=(f[-1][0],f[-1][1][:-1]+b"\x00")
        self.assertEqual(j1939_bam(f)["state"],"INVALID_PADDING")
        self.assertEqual(j1939_bam(bam(b"A"*25,65226))["state"],"UNSUPPORTED_PGN")

if __name__=="__main__":
    unittest.main()
