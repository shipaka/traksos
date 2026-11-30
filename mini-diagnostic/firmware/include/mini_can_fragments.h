#pragma once
#include "mini_can_envelope.h"

// Synthetic bench record only. Not a bus service.
namespace MiniCanFragments {
using Fragment=std::array<uint8_t,20>;
using Pair=std::array<Fragment,2>;
inline bool split(const MiniCanEnvelope::Record& r,Pair& out) {
    out={};
    MiniCanEnvelope::Wire raw;
    if(!MiniCanEnvelope::encode(r,raw))return false;
    for(unsigned n=0;n<2;++n){
        auto& f=out[n];
        f[0]=0x46;f[1]=uint8_t(n);
        for(unsigned i=0;i<4;++i)f[2+i]=uint8_t(r.sequence>>(8*i));
        for(unsigned i=0;i<14;++i)f[6+i]=raw[14*n+i];
    }
    return true;
}
inline MiniCanEnvelope::Record sample(){
    MiniCanEnvelope::Record r;
    r.sequence=1;r.millis=10;r.identifier=0x18FECA03;r.extended=true;r.length=8;
    r.bytes={{0,255,157,0,3,1,255,255}};
    return r;
}
}
