package ru.traksos.minidiagnostic;

import ru.traksos.minidiagnostic.CdpActrosMp3RecordedReply.Profile;

// Classifies already recorded frames. There is deliberately no command builder,
// transmission interface, physical route selection or live-use result.
final class CdpActrosMp3RecordedEvidence {
    private CdpActrosMp3RecordedEvidence() {}

    enum Source { USB_CAPTURE, BLUETOOTH, UNKNOWN }
    enum Stage { ADAPTER_SESSION_ACK, IDENTIFIER_ECHO, DTC_LIST }
    enum IdentityShape { LOCAL_INDEX, DATA_IDENTIFIER, EXTENDED_DATA_IDENTIFIER }

    static final class Context {
        final String vehicleProfile;
        final int modelYear;
        final Source source;
        final String adapterModelReply;
        final String adapterFirmwareReply;

        // Values come from independent recording metadata, not from the unaddressed
        // reply under review. Manual labels are not a physical verification.
        Context(String vehicleProfile, int modelYear, Source source, String adapterModelReply,
                String adapterFirmwareReply) {
            this.vehicleProfile = vehicleProfile;
            this.modelYear = modelYear;
            this.source = source;
            this.adapterModelReply = adapterModelReply;
            this.adapterFirmwareReply = adapterFirmwareReply;
        }

        boolean matches() {
            return "MERCEDES_ACTROS_MP3".equalsIgnoreCase(vehicleProfile)
                && modelYear == 2013 && source == Source.USB_CAPTURE
                && "CDP+".equals(adapterModelReply) && "3201".equals(adapterFirmwareReply);
        }
    }

    static final class Match {
        final Profile module;
        final Stage stage;

        Match(Profile module, Stage stage) {
            this.module = module;
            this.stage = stage;
        }
    }

    static Match inspect(Context context, Profile expectedModule, String text) {
        if (context == null || !context.matches() || expectedModule == null) return null;
        final CdpActrosMp3RecordedReply.RecordedPair pair = CdpActrosMp3RecordedReply.parsePair(text);
        if (pair == null) return null;

        final Profile requested = Profile.find(pair.request);
        if (requested != null) {
            return requested == expectedModule && CdpActrosMp3RecordedReply.parseReply(requested, pair.reply) != null
                ? new Match(requested, Stage.DTC_LIST) : null;
        }

        final String[] tx = pair.request.split("_", -1);
        final String[] rx = pair.reply.trim().split("[ \\t]+");
        final Signature signature = Signature.forModule(expectedModule);
        if (signature.sessionAck(tx, rx)) {
            // Bare *2 belongs to the adapter exchange, not ECU identification or zero DTC.
            return new Match(expectedModule, Stage.ADAPTER_SESSION_ACK);
        }
        if (signature.identifierEcho(tx, rx)) {
            // The positive service echo suggests identity-shaped data; no payload becomes
            // an ECU part number, serial, VIN, hardware or software version here.
            return new Match(expectedModule, Stage.IDENTIFIER_ECHO);
        }
        return null;
    }

    private enum Signature {
        MR("A8","*64B",IdentityShape.LOCAL_INDEX, false,true,0),
        BS("A4","*644",IdentityShape.LOCAL_INDEX, true,true,0),
        GS("89","*644",IdentityShape.LOCAL_INDEX, true,false,0),
        FR("02","*64B",IdentityShape.LOCAL_INDEX, true,true,0),
        INS("15","*644",IdentityShape.DATA_IDENTIFIER, true,false,0),
        SUSPENSION("91","*644",IdentityShape.DATA_IDENTIFIER, true,false,2),
        FM("3D","*644",IdentityShape.DATA_IDENTIFIER, true,false,0),
        GM("BA","*644",IdentityShape.DATA_IDENTIFIER, true,false,0),
        EAPU("40","*644",IdentityShape.EXTENDED_DATA_IDENTIFIER, false,false,1);

        private final String target;
        private final String initFamily;
        private final IdentityShape identity;
        private final boolean initShort;
        private final boolean initPadded;
        private final int initExtended;

        Signature(String target, String initFamily, IdentityShape identity,
                  boolean initShort, boolean initPadded, int initExtended) {
            this.target = target;
            this.initFamily = initFamily;
            this.identity = identity;
            this.initShort = initShort;
            this.initPadded = initPadded;
            this.initExtended = initExtended;
        }

        static Signature forModule(Profile module) {
            return valueOf(module.name());
        }

        boolean sessionAck(String[] tx, String[] rx) {
            if (!token(rx,0,"*2") || rx.length != 1
                    || !token(tx,0,initFamily) || !token(tx,1,"07")
                    || !token(tx,3,target) || !token(tx,4,"F2")) return false;
            if (initShort && tx.length == 6 && token(tx,2,"81") && token(tx,5,"3E")) return true;
            if (initPadded && tx.length == 12 && token(tx,2,"87") && token(tx,5,"3E")) {
                return allPadding(tx,6);
            }
            if (!token(tx,2,"80")) return false;
            if (initExtended == 1) return tx.length == 7 && token(tx,5,"01") && token(tx,6,"3E");
            if (initExtended == 2) {
                return tx.length == 8 && token(tx,5,"02") && token(tx,6,"3E") && token(tx,7,"01");
            }
            return false;
        }

        boolean identifierEcho(String[] tx, String[] rx) {
            if (!token(tx,0,"*608") || !token(tx,2,target) || !token(tx,3,"F2")) return false;
            if (identity == IdentityShape.LOCAL_INDEX) {
                return tx.length == 11 && token(tx,1,"87") && token(tx,4,"21")
                    && token(tx,5,"03") && allPadding(tx,6)
                    && rx.length == 7 && token(rx,0,"*97") && token(rx,1,"3")
                    && isByteTail(rx,2);
            }
            final boolean normal = identity == IdentityShape.DATA_IDENTIFIER;
            final int service = normal ? 4 : 5;
            return tx.length == (normal ? 7 : 8) && token(tx,1,normal ? "83" : "80")
                && (normal || token(tx,4,"03"))
                && token(tx,service,"22") && token(tx,service+1,"F1") && token(tx,service+2,"86")
                && rx.length == 19 && token(rx,0,"*98") && token(rx,1,"241")
                && token(rx,2,"134") && isByteTail(rx,3);
        }
    }

    private static boolean allPadding(String[] tokens, int from) {
        for (int i=from; i<tokens.length; i++) if (!"FF".equals(tokens[i])) return false;
        return true;
    }

    private static boolean isByteTail(String[] tokens, int from) {
        for (int i=from; i<tokens.length; i++) {
            if (CdpActrosMp3RecordedReply.decimal(tokens[i],255) < 0) return false;
        }
        return true;
    }

    private static boolean token(String[] tokens, int index, String expected) {
        return index < tokens.length && expected.equals(tokens[index]);
    }
}
