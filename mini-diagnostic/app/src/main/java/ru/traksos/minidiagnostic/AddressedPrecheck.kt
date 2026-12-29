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

    /** Positive reply from this exact preliminary opening, before any second session.
     * Report part numbers only for the observed BCD layouts. 21 03 is opaque. */
    fun identity(raw:String):String? {
        if(!accepts(raw))return null
        if(!f186){
            val bytes=raw.drop(1).split(' ').drop(2).map{it.toInt()}
            if(bytes.all{it==0 || it==255})return null
            return "ID 2103 · "+bytes.joinToString(" "){it.toString(16).uppercase().padStart(2,'0')}
        }
        val id=MiniEcuIdentity.check("MP3",opening,query,raw)
        return when(id.status){
            MiniEcuIdentity.Status.PART -> "Деталь A"+id.tag
            MiniEcuIdentity.Status.PART_CONFLICT -> "Деталь A"+id.tag+
                if(id.tag=="0014462717")" · возможен задний модуль HM, назначение не подтверждено"
                else " · общий номер, функция зависит от адреса"
            else -> null
        }
    }

    val commands=listOf(opening)+List(copies){query}+listOf(closing,"*203","*203")
    val labels=listOf("Предварительное открытие")+List(copies){"Опрос блока "+(it+1)}+
        listOf("Закрытие предварительного опроса","Первый статус после закрытия","Второй статус после закрытия")

    companion object {
        // EAPU B 168490 / 168780 / 173060. Separate F186 session, not a recorded prefix to 162370.
        fun forProfile(p:AddressedFaultProfile):AddressedPrecheck=when(p){
            AddressedFaultProfile.ECU_1A,AddressedFaultProfile.ECU_32 -> error("Archive only")
            AddressedFaultProfile.ECU_07->AddressedPrecheck(p.opening,"*608_87_07_F2_21_03_FF_FF_FF_FF_FF",p.closing)
            AddressedFaultProfile.ECU_A1->AddressedPrecheck(p.opening,"*608_87_A1_F2_21_03_FF_FF_FF_FF_FF",p.closing)
            AddressedFaultProfile.ECU_97->AddressedPrecheck(p.opening,"*608_83_97_F2_22_F1_86",p.closing,f186=true)
            AddressedFaultProfile.ECU_98->AddressedPrecheck(p.opening,"*608_83_98_F2_22_F1_86",p.closing,f186=true)
            AddressedFaultProfile.ECU_9D->AddressedPrecheck(p.opening,"*608_83_9D_F2_22_F1_86",p.closing,f186=true)
            AddressedFaultProfile.ECU_13->AddressedPrecheck(p.opening,"*608_83_13_F2_22_F1_86",p.closing,f186=true)
            AddressedFaultProfile.ECU_20->AddressedPrecheck(p.opening,"*608_83_20_F2_22_F1_86",p.closing,f186=true)
            AddressedFaultProfile.ECU_91->AddressedPrecheck("*644_07_81_91_F2_3E","*608_83_91_F2_22_F1_86","*607_81_91_F2_82",f186=true)
            AddressedFaultProfile.ECU_3D->AddressedPrecheck(p.opening,"*608_83_3D_F2_22_F1_86",p.closing,f186=true)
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
