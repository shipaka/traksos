#include "mini_passive_page_channel.h"
#include <cassert>
using namespace MiniPassive;
class FixtureTest final:public RxBackend,public ObservationSource{
public:
    uint32_t time=0,seq=0;
    uint8_t mask=0;
    uint32_t now()override{return time;}
    bool sample(FixtureSample& s)override{s={++seq,time,150,true,true,true,true,false,mask};return true;}
    bool cableVerified(Route)override{return true;}
    bool phyReviewed(Route)override{return true;}
    bool evidence(Evidence&)override{return false;}
    bool startReceive(Route,Counters& c)override{mask=2;c=Counters{};return true;}
    bool counters(Counters& c)override{c=Counters{};return true;}
    bool poll(Read& r)override{r=Read{};r.kind=ReadKind::Kline;r.count=1;r.bytes[0]=1;return true;}
    bool stopReceive(StopEvidence& s)override{mask=0;s=StopEvidence{};s.driverStopped=true;s.cutoffVerified=true;return true;}
    void emergencyOff()override{mask=0;}
};
int main(){
    FixtureTest f;
    PassiveSession session(f,f,{100,200,20});
    auto auth=[](MiniAuth::Role r,const MiniAuth::Id&,const MiniAuth::Nonce& p,const MiniAuth::Nonce& a,MiniAuth::Tag& t){
        for(std::size_t i=0;i<t.size();++i)t[i]=uint8_t(static_cast<uint8_t>(r)^p[i]^a[i]);
        return true;
    };
    auto mac=[](const MiniAuth::Tag& key,const MiniHeartbeat::Header& h,MiniAuth::Tag& t){
        for(std::size_t i=0;i<t.size();++i)t[i]=uint8_t(key[i]^h[i%h.size()]);
        return true;
    };
    MiniAuth::Id id{};id[0]=1;MiniAuth::Nonce p{},a{};p[0]=1;a[0]=2;
    MiniAuth::Tag proof{},confirm{},key{};
    assert(session.beginAuth(id,p,a,auth,proof));
    assert(auth(MiniAuth::Role::Phone,id,p,a,proof));assert(session.confirm(proof,auth,confirm));
    assert(auth(MiniAuth::Role::SessionKey,id,p,a,key));
    MiniHeartbeat::Session phone(true,0);MiniHeartbeat::Frame beat{},reply{};
    assert(phone.next(0,[&](const MiniHeartbeat::Header& h,MiniAuth::Tag& t){return mac(key,h,t);},beat));
    assert(session.heartbeat(beat,mac,reply));
    assert(session.beginLocal(Route::Kline,true));f.time=100;assert(session.step());
    f.time=101;assert(session.step());f.time=102;assert(session.finishLocal());
    PageChannel channel(f);LocalCapture scratch{};AuthenticatedWindow::Packet packet{};
    auto signer=[](const MiniAuth::Tag& k,const uint8_t* bytes,std::size_t n,MiniAuth::Tag& out){
        out=k;for(std::size_t i=0;i<n;++i)out[i%out.size()]^=bytes[i];return true;
    };
    assert(channel.publishLocal(session,scratch,packet,true,signer));
    assert(f.mask==0&&packet.size==0&&!session.tick()&&!channel.txAllowed());
    PassivePages::Page page{};std::size_t count=0;
    for(uint16_t i=0;;++i){
        uint8_t selector[]={0x50,1,uint8_t(i),uint8_t(i>>8)};
        ++f.time;assert(channel.select(selector,4));assert(channel.read(page));count+=page[4];
        if(page[5])break;
    }
    assert(count>40&&!channel.read(page)&&!channel.tick());
    assert(!channel.publishLocal(session,scratch,packet,true,signer));
}
