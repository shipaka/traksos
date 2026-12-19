package ru.traksos.minidiagnostic;

import java.io.*;
import java.util.*;
import java.security.MessageDigest;

public final class PhoneCatalogIndex {
    private final List<String[]> rows = new ArrayList<>();
    private PhoneCatalogIndex() {}
    public static PhoneCatalogIndex load(InputStream in) throws Exception {
        byte[] bytes = new byte[209548];
        new DataInputStream(in).readFully(bytes);
        if (in.read()!=-1) throw new IOException("Unexpected size");
        StringBuilder hex=new StringBuilder();
        for(byte b: MessageDigest.getInstance("SHA-256").digest(bytes))
            hex.append(String.format(Locale.ROOT,"%02x",b & 255));
        if(!hex.toString().equals("24a4c56cc93e3f9435865860af3a57c06e806e707ebe1a338f4557190d9b8f5f"))
            throw new IOException("Unsupported catalog");
        PhoneCatalogIndex index=new PhoneCatalogIndex();
        BufferedReader reader = new BufferedReader(new InputStreamReader(new ByteArrayInputStream(bytes),"UTF-8"));
        reader.readLine();
        String line;
        while((line=reader.readLine())!=null) index.rows.add(line.split(";",-1));
        return index;
    }
    public List<String> find(String query, boolean trucks) {return search(rows,query,trucks);}
    static List<String> search(List<String[]> rows,String query,boolean trucks) {
        String[] words=query.trim().toLowerCase(Locale.ROOT).split("\\s+");
        List<String> result=new ArrayList<>();
        outer: for(String[] r:rows) {
            if(trucks && !"HD".equals(r[8])) continue;
            for(String w:words) {
                if(w.matches("[a-f0-9]{2}")) {
                    if(!r[1].equalsIgnoreCase(w)) continue outer;
                } else if(!r[0].equals(w) && !r[2].toLowerCase(Locale.ROOT).contains(w)
                      && !r[1].equalsIgnoreCase(w)) continue outer;
            }
            result.add(r[0]+" · "+r[1]+" · "+r[2]+"\nВариант "+r[3]+" · № "+r[7]+
                (r[5].isEmpty()?"":"\nСовпадает с ID Actros "+r[5]+". Назначение может отличаться.")+
                (r[6].isEmpty()?"":"\nТот же профиль в разделах "+r[6]));
        }
        return result;
    }
}
