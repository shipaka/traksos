#pragma once
#include <array>
#include <cstdint>
#include <cstddef>

// Pure codec. No GPIO, Bluetooth, CAN controller or transmitter access.
namespace MiniCanEnvelope {
constexpr size_t size=28;
using Wire=std::array<uint8_t,size>;
struct Record {
    uint32_t sequence=0, millis=0, identifier=0;
    bool extended=false;
    uint8_t length=0;
    std::array<uint8_t,8> bytes{};
};
inline uint16_t crc(const uint8_t* data,size_t n) {
    uint16_t c=0xFFFF;
    for(size_t i=0;i<n;++i){
        c=uint16_t(c^(uint16_t(data[i])<<8));
        for(unsigned j=0;j<8;++j)c=uint16_t((c&0x8000)?(c<<1)^0x1021:c<<1);
    }
    return c;
}
inline void put32(Wire& w,size_t offset,uint32_t n) {
    for(unsigned i=0;i<4;++i)w[offset+i]=uint8_t(n>>(8*i));
}
inline uint32_t get32(const uint8_t* w,size_t offset) {
    uint32_t n=0;
    for(unsigned i=0;i<4;++i)n|=uint32_t(w[offset+i])<<(8*i);
    return n;
}
inline bool valid(const Record& r) {
    return r.sequence!=0 && r.length>=1 && r.length<=8 &&
        r.identifier<=(r.extended?0x1FFFFFFFu:0x7FFu);
}
inline bool encode(const Record& r,Wire& out) {
    out.fill(0);
    if(!valid(r))return false;
    out[0]=0x54;out[1]=0x43;out[2]=1;out[3]=r.extended?1:0;out[4]=r.length;
    put32(out,6,r.sequence);put32(out,10,r.millis);put32(out,14,r.identifier);
    for(unsigned i=0;i<r.length;++i)out[18+i]=r.bytes[i];
    const uint16_t c=crc(out.data(),size-2);
    out[26]=uint8_t(c);out[27]=uint8_t(c>>8);
    return true;
}
inline bool decode(const uint8_t* w,size_t n,Record& out) {
    out=Record{};
    if(!w||n!=size||w[0]!=0x54||w[1]!=0x43||w[2]!=1||w[3]>1||
        w[4]<1||w[4]>8||w[5]!=0)return false;
    if(crc(w,size-2)!=(uint16_t(w[26])|(uint16_t(w[27])<<8)))return false;
    for(unsigned i=18+w[4];i<26;++i)if(w[i]!=0)return false;
    Record r;
    r.sequence=get32(w,6);r.millis=get32(w,10);r.identifier=get32(w,14);
    r.extended=w[3]==1;r.length=w[4];
    for(unsigned i=0;i<r.length;++i)r.bytes[i]=w[18+i];
    if(!valid(r))return false;
    out=r;return true;
}
}
