#pragma once
#include <array>
#include <cstddef>
#include <cstdint>

// Reference transcript only; no BLE access, key storage, bus or output control.
namespace MiniAuth {
using Id=std::array<uint8_t,16>;
using Nonce=std::array<uint8_t,32>;
using Tag=std::array<uint8_t,32>;
enum class Role:uint8_t { Adapter=1, Phone=2, Confirm=3, SessionKey=4 };
static constexpr char domain[]="TRAKSOS-MINI-AUTH-V1";
using Transcript=std::array<uint8_t,sizeof(domain)+1+16+32+32>;
inline Transcript transcript(Role role,const Id& id,const Nonce& phone,const Nonce& adapter){
    Transcript out{};
    std::size_t n=0;
    for(char c:domain)out[n++]=static_cast<uint8_t>(c);
    out[n++]=static_cast<uint8_t>(role);
    for(uint8_t v:id)out[n++]=v;
    for(uint8_t v:phone)out[n++]=v;
    for(uint8_t v:adapter)out[n++]=v;
    return out;
}
inline bool equalTag(const Tag& a,const Tag& b){
    uint8_t diff=0;
    for(std::size_t i=0;i<a.size();++i)diff=static_cast<uint8_t>(diff|(a[i]^b[i]));
    return diff==0;
}
}
