#include "mini_passive_session.h"
#include <cassert>
using namespace MiniPassive;
class Fake final:public RxBackend,public ObservationSource{
public:
    uint32_t clock=0,seq=0;
    uint8_t mask=0;
    bool inhibit=true;
    unsigned offs=0;
    uint32_t now()override{return clock;}
    bool sample(FixtureSample& s)override{s={++seq,clock,150,true,true,inhibit,true,false,mask};return true;}
    bool cableVerified(Route)override{return true;}
    bool phyReviewed(Route)override{return true;}
    bool evidence(Evidence&)override{return false;} // must not bypass independent source
    bool startReceive(Route r,Counters& c)override{mask=r==Route::Kline?2:4;c=Counters{};return true;}
    bool counters(Counters& c)override{c=Counters{};return true;}
    bool poll(Read& r)override{r=Read{};r.kind=ReadKind::Kline;r.count=1;r.bytes[0]=1;return true;}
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
        assert(s.klineResult()&&s.klineResult()->count()==1&&!s.txAllowed());
        s.disconnect();assert(!s.klineResult()&&f.mask==0);
    }
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        authenticate(s);assert(s.beginLocal(Route::Kline,true));
        f.clock=100;assert(s.step());f.inhibit=false;
        f.clock=101;assert(!s.step()&&f.mask==0);
        assert(s.fixtureFault()==FixtureFault::TxInhibit&&!s.klineResult());
    }
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        authenticate(s);assert(s.beginLocal(Route::Kline,true));
        f.clock=100;assert(s.step());f.clock=2000;
        assert(!s.tick()&&f.mask==0&&!s.klineResult());
    }
    {
        Fake f;PassiveSession s(f,f,{100,200,20});
        assert(!s.beginLocal(Route::Kline,true)&&f.mask==0);
    }
}
