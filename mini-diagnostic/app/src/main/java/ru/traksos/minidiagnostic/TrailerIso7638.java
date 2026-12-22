package ru.traksos.minidiagnostic;

final class TrailerIso7638 {
    private TrailerIso7638() {}
    static String prepare(KnorrRead.Link link){
        ScaniaS6.AdapterIdentity adapter=new ScaniaS6.AdapterIdentity();
        for(int i=0;i<2;i++){
            if(!KnorrRead.idle(link))return "BUSY";
            if(i==0 && !"*CDP+".equals(link.ask("*20A")))return "ADAPTER";
            if(!adapter.accepts(link.ask("*200")) || !"*3201".equals(link.ask("*201")) ||
               !"*128".equals(link.ask("*60b")) || !"*121".equals(link.ask("*60bc")))return "ADAPTER";
        }
        return "READY";
    }

    // Only the recorded TEBS E connection sequence. An adapter ACK proves no ECU identity.
    static String wabco(KnorrRead.Link link){
        String ready=prepare(link);
        if(!"READY".equals(ready))return ready;
        if(!"*256".equals(link.ask("*66B_1_125_18CEC8F1_18CEF1C8_000_0B_18CEC8F1_0B_01_3E_FF_FF_FF_FF_FF_100#")))return "SETUP_UNCONFIRMED";
        String reply=link.ask("*606T");
        if(!"*1".equals(link.ask("*607")) || !KnorrRead.idle(link))return "CLOSE_UNCONFIRMED";
        if(reply.isEmpty())return "NO_FRAME";
        return reply.startsWith("*!") ? "REFUSED" : "UNCLASSIFIED";
    }
}
