#include "mini_passive_session.h"
#include <cassert>
using namespace MiniPassive;
class Fake final:public RxBackend,public ObservationSource{
public:
    uint32_t clock=0,seq=0;
    uint8_t mask=0;
    bool inhibit=true;
    bool canMode=false;
    unsigned offs=0;
    uint32_t now()override{return clock;}
    bool sample(FixtureSample& s)override{s={++seq,clock,150,true,true,inhibit,true,false,mask};return true;}
    bool cableVerified(Route)override{return true;}
    bool phyReviewed(Route)override{return true;}
    bool evidence(Evidence&)override{return false;} // must not bypass independent source
    bool startReceive(Route r,Counters& c)override{mask=r==Route::Kline?2:r==Route::Iso11992?1:4;c=Counters{};return true;}
    bool counters(Counters& c)override{c=Counters{};return true;}
    bool poll(Read& r)override{r=Read{};r.kind=canMode?ReadKind::Can:ReadKind::Kline;r.identifier=0x18FECA03;r.extended=true;r.count=1;r.bytes[0]=1;return true;}
    bool stopReceive(StopEvidence& s)override{mask=0;s=StopEvidence{};s.driverStopped=true;s.cutoffVerified=true;return true;}
    void emergencyOff()override{mask=0;++offs;}
};
static bool auth(MiniAuth::Role r,const MiniAuth::Id&,const MiniAuth::Nonce& p,const MiniAuth::Nonce& a,MiniAuth::Tag& t){
    for(std::size_t i=0;i<t.size();++i)t[i]=uint8_t(static_cast<uint8_t>(r)^p[i]^a[i]);
    return true;
}
static bool mac(const MiniAuth::Tag& key,const MiniHeartbeat::Header& h,MiniAuth::Tag& t){
    for(std::size_t i=0;i<t.size();++i)t[i]=uint8_t(key[i]^h[i%h.size()]);
    return true;
}
static void authenticate(PassiveSession& s){
    MiniAuth::Id id{};id[0]=1;
    MiniAuth::Nonce p{},a{};p[0]=1;a[0]=2;
    MiniAuth::Tag tag{},key{};
    assert(s.beginAuth(id,p,a,auth,tag));
    assert(auth(MiniAuth::Role::Phone,id,p,a,tag));MiniAuth::Tag confirm{};
    assert(s.confirm(tag,auth,confirm));
    assert(auth(MiniAuth::Role::SessionKey,id,p,a,key));
    MiniHeartbeat::Session phone(true,0);
    MiniHeartbeat::Frame frame{},reply{};
    assert(phone.next(0,[&](const MiniHeartbeat::Header& h,MiniAuth::Tag& t){return mac(key,h,t);},frame));
    assert(s.heartbeat(frame,mac,reply));
}
int main(){
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        authenticate(s);assert(s.beginLocal(Route::Kline,true));
        f.clock=100;assert(s.step());
        f.clock=101;assert(s.step());
        f.clock=102;assert(s.finishLocal());
        LocalCapture out{};
        assert(s.takeLocal(out,true)&&!s.txAllowed()&&f.mask==0);
        const char expected[]="KLINE1 1 0 0 0\n1 01\n";
        assert(out.route==Route::Kline&&out.format==LocalFormat::KlineText&&out.size==sizeof(expected)-1);
        for(std::size_t i=0;i<out.size;++i)assert(out.bytes[i]==static_cast<uint8_t>(expected[i]));
        assert(!s.takeLocal(out,true)&&out.size==0&&out.route==Route::Off);
    }
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        authenticate(s);assert(s.beginLocal(Route::Kline,true));
        f.clock=100;assert(s.step());f.inhibit=false;
        f.clock=101;assert(!s.step()&&f.mask==0);
        LocalCapture out{};assert(s.fixtureFault()==FixtureFault::TxInhibit&&!s.takeLocal(out,true));
    }
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        authenticate(s);assert(s.beginLocal(Route::Kline,true));
        f.clock=100;assert(s.step());f.clock=2000;
        LocalCapture out{};assert(!s.tick()&&f.mask==0&&!s.takeLocal(out,true));
    }
    {
        Fake f;f.canMode=true;PassiveSession s(f,f,{100,200,20});
        authenticate(s);assert(s.beginLocal(Route::Iso11898,true));
        f.clock=100;assert(s.step());f.clock=101;assert(s.step());
        f.clock=102;assert(s.finishLocal());
        LocalCapture out{};
        assert(s.takeLocal(out,true)&&out.route==Route::Iso11898&&out.format==LocalFormat::CanBinary);
        assert(out.size==MiniCaptureBinary::headerSize+MiniCanEnvelope::size);
        assert(out.bytes[0]==0x54&&out.bytes[1]==0x57&&out.bytes[4]==1);
        MiniCanEnvelope::Record decoded{};
        assert(MiniCanEnvelope::decode(out.bytes.data()+MiniCaptureBinary::headerSize,MiniCanEnvelope::size,decoded));
        assert(decoded.identifier==0x18FECA03&&decoded.sequence==1&&decoded.millis==1);
    }
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        authenticate(s);assert(s.beginLocal(Route::Kline,true));
        f.clock=100;assert(s.step());f.clock=101;assert(s.step());f.clock=102;assert(s.finishLocal());
        f.inhibit=false;LocalCapture out{};out.bytes.fill(0xff);out.size=10;
        assert(!s.takeLocal(out,true)&&out.size==0&&f.mask==0);
        for(auto byte:out.bytes)assert(byte==0);
    }
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        MiniAuth::Id id{};id[0]=1;MiniAuth::Nonce p{},a{};p[0]=1;a[0]=2;MiniAuth::Tag tag{};
        assert(s.beginAuth(id,p,a,auth,tag));
        f.clock=100;assert(s.tick());f.clock=10000;assert(!s.tick()&&f.mask==0);
    }
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        authenticate(s);assert(s.beginLocal(Route::Kline,true));
        f.clock=100;assert(s.step());f.clock=101;assert(s.step());f.clock=102;assert(s.finishLocal());
        LocalCapture scratch{};AuthenticatedWindow::Packet packet{};
        auto signer=[](const MiniAuth::Tag& key,const uint8_t* bytes,std::size_t n,MiniAuth::Tag& out){
            out=key;for(std::size_t i=0;i<n;++i)out[i%out.size()]^=bytes[i];return true;
        };
        assert(s.takeAuthenticated(scratch,packet,true,signer));
        assert(scratch.size==0&&packet.size>AuthenticatedWindow::header+32);
        assert(packet.bytes[0]==0x54&&packet.bytes[1]==0x50&&packet.bytes[3]==2&&packet.bytes[4]==2);
        assert(!s.takeAuthenticated(scratch,packet,true,signer)&&packet.size==0);
    }
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        assert(!s.beginLocal(Route::Kline,true)&&f.mask==0);
    }
}
