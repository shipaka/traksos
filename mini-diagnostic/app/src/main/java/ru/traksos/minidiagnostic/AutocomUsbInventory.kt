package ru.traksos.minidiagnostic

import android.content.Context
import android.content.pm.PackageManager
import android.hardware.usb.UsbManager

enum class AutocomUsbStatus { OTHER_DEVICE, INVALID_DESCRIPTOR, NO_BIDIRECTIONAL_BULK, AMBIGUOUS_LAYOUT, CANDIDATE }
data class AutocomUsbEndpoint(val address: Int, val transferType: Int, val maxPacketSize: Int)
data class AutocomUsbInterface(val number: Int, val alternate: Int, val endpoints: List<AutocomUsbEndpoint>)
data class AutocomUsbLayout(val vendorId: Int, val productId: Int, val interfaces: List<AutocomUsbInterface>)
data class AutocomUsbAssessment(val status: AutocomUsbStatus, val bulkPairs: Int)
data class AutocomUsbInventoryResult(val hostSupported: Boolean, val candidates: List<AutocomUsbAssessment>, val issue: String? = null)

// Only one public USB capture's device ID. No identity authentication, driver selection or authorization.
object AutocomUsbLayoutReview {
    const val OBSERVED_VID = 0x0403
    const val OBSERVED_PID = 0xD6DA
    private const val BULK = 2
    fun review(layout: AutocomUsbLayout): AutocomUsbAssessment {
        fun result(s: AutocomUsbStatus, n: Int = 0) = AutocomUsbAssessment(s, n)
        if (layout.vendorId != OBSERVED_VID || layout.productId != OBSERVED_PID)
            return result(AutocomUsbStatus.OTHER_DEVICE)
        if (layout.interfaces.size !in 1..32 ||
            layout.interfaces.distinctBy { it.number to it.alternate }.size != layout.interfaces.size)
            return result(AutocomUsbStatus.INVALID_DESCRIPTOR)
        var pairs = 0
        var unusual = false
        for (i in layout.interfaces) {
            if (i.number !in 0..255 || i.alternate !in 0..255 || i.endpoints.size > 30 ||
                i.endpoints.distinctBy { it.address }.size != i.endpoints.size ||
                i.endpoints.any { it.address !in 1..255 || it.address and 0x70 != 0 ||
                    it.address and 0x0F == 0 || it.transferType !in 0..3 || it.maxPacketSize !in 1..1024 })
                return result(AutocomUsbStatus.INVALID_DESCRIPTOR)
            val bulk = i.endpoints.filter { it.transferType == BULK }
            val rx = bulk.count { it.address and 0x80 != 0 }
            val tx = bulk.size - rx
            if (rx > 1 || tx > 1 || i.alternate != 0 || (bulk.isNotEmpty() && (rx == 0 || tx == 0)))
                unusual = true
            if (rx > 0 && tx > 0) pairs++
        }
        if (pairs == 0) return result(AutocomUsbStatus.NO_BIDIRECTIONAL_BULK)
        if (pairs != 1 || unusual || layout.interfaces.size != 1)
            return result(AutocomUsbStatus.AMBIGUOUS_LAYOUT, pairs)
        return result(AutocomUsbStatus.CANDIDATE, pairs)
    }
}

// Explicit inventory only: no openDevice, claimInterface, permission request, control/bulk transfers,
// serial number, device name, raw payload, network access or automatic connection.
object AutocomUsbInventory {
    fun inspect(context: Context): AutocomUsbInventoryResult {
        val supported = context.packageManager.hasSystemFeature(PackageManager.FEATURE_USB_HOST)
        if (!supported) return AutocomUsbInventoryResult(false, emptyList(), "USB_HOST_UNAVAILABLE")
        val manager = context.getSystemService(Context.USB_SERVICE) as? UsbManager
            ?: return AutocomUsbInventoryResult(true, emptyList(), "USB_SERVICE_UNAVAILABLE")
        return try {
            val matches = manager.deviceList.values.filter {
                it.vendorId == AutocomUsbLayoutReview.OBSERVED_VID &&
                    it.productId == AutocomUsbLayoutReview.OBSERVED_PID
            }
            if (matches.size > 8) return AutocomUsbInventoryResult(true, emptyList(), "DEVICE_LIMIT")
            val candidates = matches.map { d ->
                if (d.interfaceCount !in 1..32) AutocomUsbAssessment(AutocomUsbStatus.INVALID_DESCRIPTOR, 0)
                else {
                    val interfaces = (0 until d.interfaceCount).map { n ->
                        val i = d.getInterface(n)
                        val endpoints = if (i.endpointCount > 30) emptyList() else (0 until i.endpointCount).map { e ->
                            val ep = i.getEndpoint(e)
                            AutocomUsbEndpoint(ep.address, ep.type, ep.maxPacketSize)
                        }
                        if (i.endpointCount > 30) AutocomUsbInterface(-1, 0, emptyList())
                        else AutocomUsbInterface(i.id, i.alternateSetting, endpoints)
                    }
                    AutocomUsbLayoutReview.review(AutocomUsbLayout(d.vendorId, d.productId, interfaces))
                }
            }
            AutocomUsbInventoryResult(true, candidates)
        } catch (_: RuntimeException) {
            AutocomUsbInventoryResult(true, emptyList(), "INVENTORY_UNAVAILABLE")
        }
    }
}
