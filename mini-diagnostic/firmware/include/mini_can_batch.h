#pragma once
#include "mini_can_fragments.h"

// Bounded, fail-closed synthetic batch, no physical bus or GPIO.
// Once sealed or failed, cannot accept more records until a new buffer is constructed.
namespace MiniCanBatch {
constexpr size_t capacity=3;
using Manifest=std::array<uint8_t,10>;
class Buffer {
    std::array<MiniCanEnvelope::Record,capacity> rows_{};
    size_t count_=0;
    bool failed_=false,sealed_=false;
public:
    bool push(const MiniCanEnvelope::Record& r) {
        if(failed_||sealed_||count_>=capacity||!MiniCanEnvelope::valid(r)||
           r.sequence!=count_+1||(count_&&r.millis<rows_[count_-1].millis)){
            failed_=true;return false;
        }
        rows_[count_++]=r;return true;
    }
    bool seal(){if(failed_||count_!=capacity){failed_=true;return false;}sealed_=true;return true;}
    bool ready() const{return sealed_&&!failed_;}
    bool fragment(size_t i,MiniCanFragments::Fragment& out) const {
        out.fill(0);
        if(!ready()||i>=capacity*2)return false;
        MiniCanFragments::Pair p;
        if(!MiniCanFragments::split(rows_[i/2],p))return false;
        out=p[i%2];return true;
    }
    Manifest manifest() const {
        Manifest m{{0x42,1,uint8_t(count_),uint8_t(ready()?0:1),1,0,0,0,0,0}};
        const auto c=MiniCanEnvelope::crc(m.data(),8);m[8]=uint8_t(c);m[9]=uint8_t(c>>8);
        return m;
    }
};
inline Buffer sample(){
    Buffer b;
    auto r=MiniCanFragments::sample();b.push(r);
    r.sequence=2;r.millis=20;r.identifier=0x18FECB03;r.bytes={{0,255,158,0,4,1,255,255}};b.push(r);
    r.sequence=3;r.millis=30;r.identifier=0x7E8;r.extended=false;r.bytes={{7,0x59,2,255,0x12,0x34,0x56,1}};b.push(r);
    b.seal();return b;
}
}
