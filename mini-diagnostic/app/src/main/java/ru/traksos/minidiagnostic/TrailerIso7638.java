package ru.traksos.minidiagnostic;

final class TrailerIso7638 {
    private TrailerIso7638() {}
    static String prepare(KnorrRead.Link link){
        return CdpPreparation.run(link,new ScaniaS6.AdapterIdentity());
    }
    static final String F1="*66B_1_125_18CEC8F1_18CEF1C8_000_0B_18CEC8F1_0B_01_3E_FF_FF_FF_FF_FF_100#";
    // CDP+ 83d021ca: 1b888 -> 16474 -> 165d6 emits *2, not a UDS reply.
    static String transport(String reply){
        if(reply.isEmpty())return "NO_FRAME";
        if(reply.equals("*2"))return "TRANSPORT_ACK";
        return reply.startsWith("*!") ? "REFUSED" : "UNCLASSIFIED";
    }
    // Only the recorded TEBS E connection sequence. An adapter ACK proves no ECU identity.
    static String wabco(KnorrRead.Link link){
        String ready=prepare(link);
        if(!"READY".equals(ready))return ready;
        if(!"*256".equals(link.ask(F1)))return "SETUP_UNCONFIRMED";
        String reply=link.ask("*606T");
        if(!"*1".equals(link.ask("*607")) || !KnorrRead.idle(link))return "CLOSE_UNCONFIRMED";
        return transport(reply);
    }
}
