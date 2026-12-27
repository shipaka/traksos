package ru.traksos.minidiagnostic

// Manual lookup isolates local SPN numbers from generic SAE and from server requests.
internal enum class MiniWabcoProfile(val title:String, val find:(Int,Int)->String?) {
    IABS("Прицеп · iABS (MM19001)",MiniIabs::find),
    ECAS24("OptiRide CAN II · 24 В",MiniEcas24::find),
    ECAS12("OptiRide CAN II · 12 В",MiniEcas12::find),
    ABS_E("ABS E (MM0112)",MiniAbsE::find),
    MBSP("mBSP · 12 В",MiniWabcoMbsp::find);

    fun display(q:MiniDtcQuery):String? {
        if(!q.bySpn || !q.codeInputValid() || !q.fmiInputValid())return null
        val n=q.value.trim().toInt()
        val f=q.fmi.trim().toIntOrNull()
        val lines=(if(f==null)0..31 else f..f).mapNotNull{mode->
            find(n,mode)?.let{"FMI $mode · $it"}
        }
        if(lines.isEmpty())return "В этом справочнике нет совпадения. Сверьте блок, SPN и FMI."
        return "SPN $n\n"+lines.joinToString("\n")
    }
}
