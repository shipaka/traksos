#include "mini_auth_adapter_transport.h"
#include <cassert>
int main(){
    using namespace MiniAuthBle;
    using namespace MiniAuth;
    auto auth=[](Role role,const Id&,const Nonce& p,const Nonce& a,Tag& out){
        for(std::size_t i=0;i<out.size();++i)out[i]=uint8_t(static_cast<uint8_t>(role)^p[i]^a[i]);
        return true;
    };
    auto mac=[](const Tag& key,const MiniHeartbeat::Header& h,Tag& out){
        for(std::size_t i=0;i<out.size();++i)out[i]=uint8_t(key[i]^h[i%h.size()]);
        return true;
    };
    Nonce p{},a{};a[0]=42;Id id{};id[0]=1;
    auto fresh=[&](Nonce& n){n=a;return true;};
    AdapterTransport t;
    Body hello{};hello[0]=1;
    auto send=[&](Kind kind,const uint8_t* body,std::size_t size,uint32_t now){
        for(std::size_t i=0;i<(size+15)/16;++i){
            Frame f{};assert(encode(kind,body,size,i,f));
            if(!t.accept(now+static_cast<uint32_t>(i),f.data(),f.size(),fresh,auth,mac))return false;
        }
        return true;
    };
    auto pull=[&](Kind k,uint32_t now,Body& out){
        Receiver r(k,now);
        for(std::size_t i=0;i<(length(k)+15)/16;++i){
            Frame f{};assert(t.pull(now+static_cast<uint32_t>(i),static_cast<uint8_t>(k),static_cast<uint8_t>(i),f));
            assert(r.accept(f,now+static_cast<uint32_t>(i))!=State::Failed);
        }
        std::size_t size=0;assert(r.take(now+10,out,size)&&size==length(k));
    };
    t.start(0,id);assert(send(Kind::Hello,hello.data(),48,1));
    Body out{};pull(Kind::AdapterProof,10,out);assert(out[0]==1&&out[16]==42&&out[48]==(1^42));
    Tag proof{},key{};assert(auth(Role::Phone,id,p,a,proof));
    assert(send(Kind::PhoneProof,proof.data(),proof.size(),30));pull(Kind::Confirm,40,out);
    assert(out[0]==(3^42)&&t.phase()==AdapterTransport::Phase::Heartbeat);
    assert(auth(Role::SessionKey,id,p,a,key));
    auto signer=[&](const MiniHeartbeat::Header& h,Tag& tag){return mac(key,h,tag);};
    MiniHeartbeat::Session phone(true,51);
    MiniHeartbeat::Frame heartbeat{},reply{};
    assert(phone.next(52,signer,heartbeat));assert(send(Kind::PhoneHeartbeat,heartbeat.data(),heartbeat.size(),53));
    pull(Kind::AdapterHeartbeat,60,out);
    for(std::size_t i=0;i<reply.size();++i)reply[i]=out[i];
    assert(phone.accept(71,reply,signer));
    auto captureMac=[](const Tag& k,const uint8_t* bytes,std::size_t n,Tag& tag){
        tag=k;
        for(std::size_t i=0;i<n;++i)tag[i%tag.size()]^=bytes[i];
        return true;
    };
    auto pullCapture=[&](Kind kind,uint32_t now,MiniAuthCapture::Kind sampleKind,uint32_t sequence){
        Receiver r(kind,now);Body received{};
        const auto count=(length(kind)+15)/16;
        for(std::size_t i=0;i<count;++i){
            Frame f{};const auto at=now+static_cast<uint32_t>(i);
            assert(t.pullCapture(at,static_cast<uint8_t>(kind),static_cast<uint8_t>(i),captureMac,f));
            assert(r.accept(f,at)==(i+1==count?State::Complete:State::More));
        }
        std::size_t n=0;assert(r.take(now+static_cast<uint32_t>(count),received,n));
        MiniAuthCapture::Packet expected{};std::size_t expectedSize=0;
        assert(MiniAuthCapture::seal(sampleKind,sequence,[&](const uint8_t* p,std::size_t size,Tag& tag){
            return captureMac(key,p,size,tag);
        },expected,expectedSize));
        assert(n==expectedSize&&n==length(kind));
        for(std::size_t i=0;i<n;++i)assert(received[i]==expected[i]);
    };
    pullCapture(Kind::CanCapture,72,MiniAuthCapture::Kind::Can,1);
    assert(phone.next(95,signer,heartbeat));assert(send(Kind::PhoneHeartbeat,heartbeat.data(),heartbeat.size(),96));
    pull(Kind::AdapterHeartbeat,100,out);
    for(std::size_t i=0;i<reply.size();++i)reply[i]=out[i];
    assert(phone.accept(111,reply,signer));
    pullCapture(Kind::KlineCapture,112,MiniAuthCapture::Kind::Kline,2);
    assert(phone.next(125,signer,heartbeat));assert(send(Kind::PhoneHeartbeat,heartbeat.data(),heartbeat.size(),126));
    pull(Kind::AdapterHeartbeat,130,out);
    for(std::size_t i=0;i<reply.size();++i)reply[i]=out[i];
    assert(phone.accept(141,reply,signer));
    assert(t.phase()==AdapterTransport::Phase::Finished);
    assert(t.tick(141));
    // Even a fresh valid fourth heartbeat must be rejected.
    assert(phone.next(142,signer,heartbeat));
    assert(!send(Kind::PhoneHeartbeat,heartbeat.data(),heartbeat.size(),143));
    assert(t.phase()==AdapterTransport::Phase::Closed);
    t.start(160,id);assert(send(Kind::Hello,hello.data(),48,161));
    Frame f{};assert(!t.pull(170,2,1,f));assert(t.phase()==AdapterTransport::Phase::Closed);
    t.start(200,id);assert(send(Kind::Hello,hello.data(),48,201));
    assert(!send(Kind::PhoneProof,proof.data(),proof.size(),205));
    t.start(300,id);assert(!t.tick(10300));
    // A client cannot skip the CAN capture even with a valid second heartbeat.
    t.start(11000,id);assert(send(Kind::Hello,hello.data(),48,11001));
    pull(Kind::AdapterProof,11010,out);
    assert(send(Kind::PhoneProof,proof.data(),proof.size(),11030));pull(Kind::Confirm,11040,out);
    MiniHeartbeat::Session skipped(true,11051);
    assert(skipped.next(11052,signer,heartbeat));
    assert(send(Kind::PhoneHeartbeat,heartbeat.data(),heartbeat.size(),11053));
    pull(Kind::AdapterHeartbeat,11060,out);
    for(std::size_t i=0;i<reply.size();++i)reply[i]=out[i];
    assert(skipped.accept(11071,reply,signer));
    assert(skipped.next(11072,signer,heartbeat));
    assert(!send(Kind::PhoneHeartbeat,heartbeat.data(),heartbeat.size(),11073));
    assert(t.phase()==AdapterTransport::Phase::Closed);
}
