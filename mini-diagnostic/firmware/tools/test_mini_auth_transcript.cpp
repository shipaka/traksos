#include "mini_auth_transcript.h"
#include <cassert>
#include <cstring>
int main(){
    MiniAuth::Id id{};
    MiniAuth::Nonce phone{},adapter{};
    for(std::size_t i=0;i<id.size();++i)id[i]=static_cast<uint8_t>(i);
    for(std::size_t i=0;i<phone.size();++i){phone[i]=static_cast<uint8_t>(i+32);adapter[i]=static_cast<uint8_t>(i+64);}
    auto a=MiniAuth::transcript(MiniAuth::Role::Adapter,id,phone,adapter);
    auto p=MiniAuth::transcript(MiniAuth::Role::Phone,id,phone,adapter);
    assert(a.size()==102);
    assert(std::memcmp(a.data(),"TRAKSOS-MINI-AUTH-V1",21)==0);
    assert(a[20]==0 && a[21]==1 && p[21]==2);
    for(std::size_t i=0;i<16;++i)assert(a[22+i]==i);
    for(std::size_t i=0;i<32;++i){assert(a[38+i]==i+32);assert(a[70+i]==i+64);}
    MiniAuth::Tag tag{},other{};
    assert(MiniAuth::equalTag(tag,other));other[31]=1;assert(!MiniAuth::equalTag(tag,other));
}
