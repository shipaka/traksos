#include "mini_confirmed_heartbeat.h"
#include <cassert>
int main(){
    using namespace MiniAuth;
    auto auth=[](Role role,const Id&,const Nonce& p,const Nonce& a,Tag& out){
        for(std::size_t i=0;i<out.size();++i)out[i]=uint8_t(static_cast<uint8_t>(role)^p[i]^a[i]);
        return true;
    };
    auto mac=[](const Tag& key,const MiniHeartbeat::Header& h,Tag& out){
        for(std::size_t i=0;i<out.size();++i)out[i]=uint8_t(key[i]^h[i%h.size()]);
        return true;
    };
    ConfirmedHeartbeat device;
    Id id{};Nonce p{},a{};a[0]=9;
    Tag response{},proof{},ack{},key{};
    MiniHeartbeat::Frame frame{},reply{};
    assert(!device.next(0,mac,reply));
    assert(device.begin(1,id,p,a,auth,response));
    assert(auth(Role::Phone,id,p,a,proof));
    assert(device.confirm(2,proof,auth,ack)&&device.open());
    assert(auth(Role::SessionKey,id,p,a,key));
    auto signer=[&](const MiniHeartbeat::Header& h,Tag& out){return mac(key,h,out);};
    MiniHeartbeat::Session phone(true,2);
    assert(phone.next(3,signer,frame)&&device.accept(3,frame,mac));
    assert(device.next(4,mac,reply)&&phone.accept(4,reply,signer));
    assert(!device.accept(5,frame,mac)&&!device.open());
    assert(!device.next(6,mac,reply));
    a[0]=10;
    assert(device.begin(10,id,p,a,auth,response));
    assert(!device.confirm(11,proof,auth,ack));
    assert(device.begin(20,id,p,a,auth,response));
    assert(auth(Role::Phone,id,p,a,proof));
    assert(device.confirm(21,proof,auth,ack));
    assert(!device.accept(22,frame,mac)&&!device.open());
    assert(device.begin(30,id,p,a,auth,response));
    assert(device.confirm(31,proof,auth,ack));
    device.tick(2031);assert(!device.open());
}
