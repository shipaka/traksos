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
    assert(!send(Kind::PhoneHeartbeat,heartbeat.data(),heartbeat.size(),72));
    assert(t.phase()==AdapterTransport::Phase::Closed);
    t.start(100,id);assert(send(Kind::Hello,hello.data(),48,101));
    Frame f{};assert(!t.pull(110,2,1,f));assert(t.phase()==AdapterTransport::Phase::Closed);
    t.start(200,id);assert(send(Kind::Hello,hello.data(),48,201));
    assert(!send(Kind::PhoneProof,proof.data(),proof.size(),205));
    t.start(300,id);assert(!t.tick(10300));
}
