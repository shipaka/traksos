package ru.traksos.minidiagnostic;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** Observed MP3 list layouts only. No outgoing or ECU inference. */
final class RecordedDtcListComparison {
    // "*88 255" followed by up to 255 triples of decimal bytes, without CR.
    static final int MAX_LIST_CHARS = 7 + 255 * 12;

    static final class Snapshot {
        final String mode;
        final Map<String,List<Integer>> records;
        Snapshot(String mode, Map<String,List<Integer>> records) {
            this.mode=mode;
            this.records=Collections.unmodifiableMap(new LinkedHashMap<>(records));
        }
        int count() { return records.size(); }
    }
    static final class Difference {
        final List<String> retained=new ArrayList<>(), absent=new ArrayList<>(),
                added=new ArrayList<>(), changed=new ArrayList<>();
        private Difference() {}
    }
    private static String hexByte(int n) { return String.format(Locale.ROOT,"%02X",n); }
    private static String decimalPart(int n) { return String.format(Locale.ROOT,"%02d",n); }

    static Snapshot parse(String mode,String reply) {
        if (reply==null || reply.length()>MAX_LIST_CHARS || !reply.startsWith("*")) return null;
        final boolean counted="18".equals(mode);
        final int width=counted ? 3 : "114".equals(mode) ? 4 : "115".equals(mode) ? 5 : 0;
        if(width==0) return null;
        String[] parts=reply.substring(1).split(" ",-1);
        if(parts.length<2) return null;
        int[] b=new int[parts.length];
        for(int i=0;i<parts.length;i++) {
            String s=parts[i];
            if(s.length()<1 || s.length()>3 || (s.length()>1 && s.charAt(0)=='0')) return null;
            int v=0;
            for(int j=0;j<s.length();j++) {
                char c=s.charAt(j);
                if(c<'0'||c>'9') return null;
                v=v*10+c-'0';
            }
            if(v>255) return null;
            b[i]=v;
        }
        int count;
        if(counted) {
            if(b[0]!=88 || b.length!=2+3*b[1]) return null;
            count=b[1];
        } else {
            if(b[0]!=b.length || b[1]!=225 || (b.length-2)%width!=0) return null;
            count=(b.length-2)/width;
        }
        Map<String,List<Integer>> records=new LinkedHashMap<>();
        for(int i=2;i<b.length;i+=width) {
            if(!counted && (b[i]>99 || b[i+1]>99)) return null;
            String id=counted ? hexByte(b[i])+hexByte(b[i+1]) : decimalPart(b[i])+decimalPart(b[i+1]);
            if("0000".equals(id) || records.containsKey(id)) return null;
            List<Integer> extra=new ArrayList<>();
            for(int j=2;j<width;j++) extra.add(b[i+j]);
            records.put(id,Collections.unmodifiableList(extra));
        }
        return records.size()==count ? new Snapshot(mode,records) : null;
    }

    static Difference compare(Snapshot before,Snapshot after) {
        if(before==null || after==null || !before.mode.equals(after.mode)) return null;
        Difference diff=new Difference();
        for(Map.Entry<String,List<Integer>> entry:before.records.entrySet()) {
            String id=entry.getKey();
            if(after.records.containsKey(id)) {
                diff.retained.add(id);
                if(!entry.getValue().equals(after.records.get(id))) diff.changed.add(id);
            } else diff.absent.add(id);
        }
        for(String id:after.records.keySet()) if(!before.records.containsKey(id)) diff.added.add(id);
        return diff;
    }
}
