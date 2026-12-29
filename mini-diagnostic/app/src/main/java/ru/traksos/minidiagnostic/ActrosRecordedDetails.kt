package ru.traksos.minidiagnostic

// USB MP3, three recordings. Never synthesize a request from arbitrary DTC bytes.
internal object ActrosRecordedDetails {
    private val commands = mapOf(
        (AddressedFaultProfile.ECU_20 to "2B14") to "*608_83_20_F2_17_2B_14",
        (AddressedFaultProfile.ECU_3D to "641E") to "*608_83_3D_F2_17_64_1E",
        (AddressedFaultProfile.ECU_3D to "681E") to "*608_83_3D_F2_17_68_1E",
        (AddressedFaultProfile.ECU_3D to "6820") to "*608_83_3D_F2_17_68_20",
        (AddressedFaultProfile.ECU_3D to "691E") to "*608_83_3D_F2_17_69_1E",
        (AddressedFaultProfile.ECU_3D to "6C1E") to "*608_83_3D_F2_17_6C_1E",
        (AddressedFaultProfile.ECU_3D to "711E") to "*608_83_3D_F2_17_71_1E",
        (AddressedFaultProfile.ECU_91 to "29C8") to "*608_80_91_F2_03_17_29_C8",
        (AddressedFaultProfile.ECU_91 to "29C9") to "*608_80_91_F2_03_17_29_C9",
        (AddressedFaultProfile.ECU_91 to "2AC8") to "*608_80_91_F2_03_17_2A_C8",
        (AddressedFaultProfile.ECU_91 to "5134") to "*608_80_91_F2_03_17_51_34",
        (AddressedFaultProfile.ECU_91 to "651E") to "*608_80_91_F2_03_17_65_1E",
        (AddressedFaultProfile.ECU_91 to "6522") to "*608_80_91_F2_03_17_65_22",
        (AddressedFaultProfile.ECU_91 to "6622") to "*608_80_91_F2_03_17_66_22",
        (AddressedFaultProfile.ECU_91 to "681E") to "*608_80_91_F2_03_17_68_1E",
        (AddressedFaultProfile.ECU_91 to "691E") to "*608_80_91_F2_03_17_69_1E",
        (AddressedFaultProfile.ECU_91 to "6B1E") to "*608_80_91_F2_03_17_6B_1E",
        (AddressedFaultProfile.ECU_91 to "6C1E") to "*608_80_91_F2_03_17_6C_1E",
        (AddressedFaultProfile.ECU_97 to "2317") to "*608_83_97_F2_17_23_17",
        (AddressedFaultProfile.ECU_9D to "0200") to "*608_83_9D_F2_17_02_00",
    )

    fun searchCommands(profile:AddressedFaultProfile):List<String> =
        commands.filterKeys{it.first==profile}.values.toList()

    fun requests(p: AddressedFaultProfile, reply: String): List<Pair<String,String>> {
        if (p.fieldRequest == null || !p.canReadList || p.summary(reply) == null) return emptyList()
        return p.screenCodes(reply).mapNotNull { line ->
            val code = line.removePrefix("Код ")
            commands[p to code]?.let { code to it }
        }.take(5)
    }

    fun record(p: AddressedFaultProfile, code: String, raw: String): String? {
        if ((p to code) !in commands) return null
        val width = if (p == AddressedFaultProfile.ECU_9D) 10 else 9
        val bytes = AddressedFaultRead.detailBytes(raw, code, width) ?: return null
        return p.name.removePrefix("ECU_") + " · запись HEX " + bytes
    }
}
