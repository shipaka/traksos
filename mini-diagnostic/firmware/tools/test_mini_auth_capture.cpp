#include "mini_auth_capture.h"
#include "mini_auth_ble_framing.h"
#include <cassert>
int main(){
    using namespace MiniAuthCapture;
    auto signer=[](const uint8_t* body,std::size_t n,MiniAuth::Tag& out){
        for(std::size_t i=0;i<n;++i)out[i%out.size()]^=body[i];
        return true;
    };
    Packet packet{};std::size_t used=0;
    assert(seal(Kind::Can,1,signer,packet,used));
    assert(used==10+10+8*28+32);
    assert(used==MiniAuthBle::length(MiniAuthBle::Kind::CanCapture));
    assert(packet[0]==0x54&&packet[1]==0x41&&packet[2]==1&&packet[3]==1&&packet[7]==1);
    assert(packet[10]==0x54&&packet[11]==0x57);
    assert(seal(Kind::Kline,2,signer,packet,used));
    assert(used==92&&used==MiniAuthBle::length(MiniAuthBle::Kind::KlineCapture));
    assert(packet[3]==2&&packet[7]==2&&packet[10]==0x4b&&packet[11]==0x4c);
    assert(!seal(Kind::Can,0,signer,packet,used)&&used==0);
    assert(!seal(static_cast<Kind>(9),1,signer,packet,used)&&used==0);
    auto reject=[](const uint8_t*,std::size_t,MiniAuth::Tag&){return false;};
    assert(!seal(Kind::Can,1,reject,packet,used)&&used==0);
    for(auto byte:packet)assert(byte==0);
}
