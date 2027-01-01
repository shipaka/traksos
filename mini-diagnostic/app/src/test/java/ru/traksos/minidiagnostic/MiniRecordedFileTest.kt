package ru.traksos.minidiagnostic

import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.*
import org.junit.Test

class MiniRecordedFileTest {
    private fun record(s: String) = s.toByteArray().joinToString(" ") { "%02X".format(it) }
    private fun tx(q: String) = "1 TX_ATTEMPT " + record(q + "\r") + "\n2 EVENT TX_OK\n"
    private fun rx(s: String) = "3 RX " + record(s) + "\n"
    private val open = tx(MiniIsuzuTk4.open) + rx("*1\r") + tx(MiniIsuzuTk4.setup) + rx("*2000\r")
    private val attempt = tx(MiniIsuzuTk4.command)
    private val sample = "*108 241 41 89 66 83 16 89 0 0 210"
    private val header = "--- SESSION test ---\nSTART MODE=fieldRead\n"
    private fun read(b: ByteArray) = MiniRecordedFile.read(b.inputStream())
    private fun zip(path: String, data: ByteArray): ByteArray {
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { z ->
            z.putNextEntry(ZipEntry("README.txt"))
            z.write("ignored".toByteArray())
            z.closeEntry()
            z.putNextEntry(ZipEntry(path))
            z.write(data)
            z.closeEntry()
        }
        return out.toByteArray()
    }
    private fun rejected(b: ByteArray) {
        assertTrue(runCatching { read(b) }.isFailure)
    }

    @Test fun splitResponsesAndZipStayLocal() {
        val s = header + open + attempt + rx(sample.take(12)) + rx(sample.drop(12) + " \r") +
            "4 END private text\n" + header + tx("*203") + rx("*private\r")
        val data = s.toByteArray()
        val r = read(data)
        assertEquals(2, r.sessions)
        assertEquals(r.rows, read(zip("autocom.txt",data)).rows)
        assertEquals(MiniRecordedExchange.State.LIST,r.rows.single().state)
        assertTrue("C0253" in r.rows.single().detail)
        assertFalse("private" in r.toString())
        rejected(zip("other/autocom.txt",data))
        rejected(zip("autocom.txt",ByteArray(6 * 1024 * 1024 + 1)))
        rejected("unknown".toByteArray())
    }

    @Test fun neverSplicePairs() {
        for (middle in listOf("4 END x\n" + header, tx("*607") + rx("*1\r"),
            "2 EVENT TX_FAILED\n", "2 RX XX\n")) {
            val r = read((header + open + middle + attempt + rx(sample + "\r")).toByteArray())
            assertTrue(r.rows.none { it.state == MiniRecordedExchange.State.LIST })
        }
        for (response in listOf(sample, sample + "\r*1\r", sample.dropLast(1) + "\r", "")) {
            val r = read((header + open + attempt + rx(response)).toByteArray())
            assertTrue(r.rows.none { it.state == MiniRecordedExchange.State.LIST })
        }
    }

    private class Usb {
        val file = ByteArrayOutputStream()
        fun buffer(size: Int) = ByteBuffer.allocate(size).order(ByteOrder.LITTLE_ENDIAN)
        init {
            file.write(buffer(24).putInt(0xa1b2c3d4.toInt()).putShort(2).putShort(4)
                .putLong(0).putInt(65535).putInt(249).array())
        }
        fun packet(d: Int, ep: Int, done: Int, status: Int, data: ByteArray) {
            val size = 27 + data.size
            file.write(buffer(43).putLong(0).putInt(size).putInt(size).putShort(27)
                .putLong(145).putInt(status).putShort(9).put(done.toByte()).putShort(1)
                .putShort(d.toShort()).put(ep.toByte()).put(3).putInt(data.size).array())
            file.write(data)
        }
        fun put(q: String, response: String, device: Int = 1, status: Int = 0, target: Int = device) {
            packet(device,2,0,75,(q + "\r").toByteArray())
            packet(device,2,1,status,byteArrayOf())
            val data = ByteArrayOutputStream()
            for (s in (response + "\r").chunked(62)) {
                data.write(byteArrayOf(17,96))
                data.write(s.toByteArray())
            }
            packet(target,129,1,0,data.toByteArray())
        }
    }
    @Test fun unwrapEveryFtdiPacketAndSeparateDevices() {
        fun fixture(status: Int = 0, target: Int = 1): ByteArray {
            val u = Usb()
            u.put("*650","*1")
            u.put("*652_9_8","*ISO 15765-4 (CAN 29-250)")
            u.put("*650","*1",device=2)
            u.put("*608 01 03","*01 43 09 01 01 01 02 01 03 01 04 01 05 01 06 01 07 01 08 01 09",
                status=status,target=target)
            return u.file.toByteArray()
        }
        val good = fixture()
        val row = read(good).rows.single()
        assertTrue(row.detail.endsWith("P0109"))
        assertEquals(1,row.session)
        assertEquals(10,row.number)
        for (bytes in listOf(fixture(1), fixture(target=2))) {
            assertTrue(read(bytes).rows.none { it.state == MiniRecordedExchange.State.LIST })
        }
        rejected(good.copyOf(good.size - 1))
        rejected(good.copyOf().apply { this[20] = 1 })
        rejected(good.copyOf().apply { this[32] = 0 })
    }
}
