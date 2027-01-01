package ru.traksos.minidiagnostic

// Closed, read-only plans. A catalog label or user-entered address cannot create a plan.
// B opening frames 14274, 47540, 74614, 132546, 144042, 68364.
// A repeats the successful MR, BS and GM cycles at 54104, 64712 and 38570.
internal class AddressedPrecheck private constructor(
    val opening:String, val query:String, val closing:String,
    val copies:Int=1, private val f186:Boolean=false
) {
    // Shared by the driver and archive. Only the echo and recorded frame shape
    // are tested. The payload is neither a VIN nor proof of a vehicle model.
    fun accepts(raw:String):Boolean {
        if(raw.length !in 2..95 || !raw.startsWith("*"))return false
        val words=raw.drop(1).split(' ')
        if(words.size!=(if(f186)19 else 7))return false
        if(words.any{it.length !in 1..3 || it.any{c->c !in '0'..'9'} ||
                    (it.length>1 && it.first()=='0') || it.toInt()>255})return false
        return if(f186)words.take(3)==listOf("98","241","134") else words.take(2)==listOf("97","3")
    }

    val commands=listOf(opening)+List(copies){query}+listOf(closing,"*203","*203")
    val labels=listOf("Предварительное открытие")+List(copies){"Опрос блока "+(it+1)}+
        listOf("Закрытие предварительного опроса","Первый статус после закрытия","Второй статус после закрытия")

    companion object {
        // EAPU B 168490 / 168780 / 173060. Separate F186 session, not a recorded prefix to 162370.
        fun forProfile(p:AddressedFaultProfile):AddressedPrecheck=when(p){
            AddressedFaultProfile.ECU_07,
            AddressedFaultProfile.ECU_97,
            AddressedFaultProfile.ECU_98,
            AddressedFaultProfile.ECU_1A,
            AddressedFaultProfile.ECU_9D,
            AddressedFaultProfile.ECU_A1,
            AddressedFaultProfile.ECU_13,
            AddressedFaultProfile.ECU_20,
            AddressedFaultProfile.ECU_91,
            AddressedFaultProfile.ECU_3D,
            AddressedFaultProfile.ECU_32 -> error("Direct list only")
            AddressedFaultProfile.MR->AddressedPrecheck(Mp3Snapshot.MR.identificationInit,
                "*608_87_A8_F2_21_03_FF_FF_FF_FF_FF",Mp3Snapshot.MR.identificationClose,2)
            AddressedFaultProfile.BS->AddressedPrecheck(Mp3Snapshot.BS.identificationInit,
                "*608_87_A4_F2_21_03_FF_FF_FF_FF_FF",Mp3Snapshot.BS.identificationClose)
            AddressedFaultProfile.GS->AddressedPrecheck(Mp3Snapshot.GS.identificationInit,
                "*608_87_89_F2_21_03_FF_FF_FF_FF_FF",Mp3Snapshot.GS.identificationClose)
            AddressedFaultProfile.FR->AddressedPrecheck("*64B_07_81_02_F2_3E",
                "*608_87_02_F2_21_03_FF_FF_FF_FF_FF","*607_81_02_F2_82")
            AddressedFaultProfile.GM->AddressedPrecheck(p.opening,"*608_83_BA_F2_22_F1_86",p.closing,f186=true)
            AddressedFaultProfile.SUSPENSION->AddressedPrecheck(p.opening,"*608_83_91_F2_22_F1_86",p.closing,f186=true)
            AddressedFaultProfile.FM->AddressedPrecheck(p.opening,"*608_83_3D_F2_22_F1_86",p.closing,f186=true)
            AddressedFaultProfile.EAPU->AddressedPrecheck(p.opening,"*608_80_40_F2_03_22_F1_86",p.closing,f186=true)
            AddressedFaultProfile.INS->AddressedPrecheck(p.opening,"*608_83_15_F2_22_F1_86",p.closing,f186=true)
        }
    }
}
