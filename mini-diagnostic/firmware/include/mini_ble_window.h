#pragma once
#include "mini_capture_binary.h"
#include "mini_can_fragments.h"

// Immutable bench window pages. Selector reads data only, never commands a bus.
namespace MiniBleWindow {
constexpr size_t payload=14;
constexpr size_t maxBytes=MiniCaptureBinary::headerSize+MiniCapture::capacity*MiniCanEnvelope::size;
constexpr size_t maxPages=(maxBytes+payload-1)/payload;
using Page=std::array<uint8_t,20>;
class Store {
    std::array<uint8_t,maxBytes> bytes_{};
    size_t used_=0;
public:
    bool load(const MiniCapture::Buffer& buffer){
        used_=0;
        const bool ok=MiniCaptureBinary::write(buffer,[this](const uint8_t* p,size_t n){
            if(n>bytes_.size()-used_)return false;
            for(size_t i=0;i<n;++i)bytes_[used_++]=p[i];
            return true;
        });
        if(!ok)used_=0;
        return ok;
    }
    bool select(const uint8_t* command,size_t n,Page& out)const{
        out.fill(0);
        if(!command||n!=4||command[0]!=0x57||command[1]!=1)return false;
        const size_t index=size_t(command[2])|(size_t(command[3])<<8);
        const size_t offset=index*payload;
        if(index>=maxPages||offset>=used_)return false;
        const size_t count=(used_-offset<payload)?used_-offset:payload;
        out[0]=0x57;out[1]=1;out[2]=uint8_t(index);out[3]=uint8_t(index>>8);
        out[4]=uint8_t(count);out[5]=(offset+count==used_)?1:0;
        for(size_t i=0;i<count;++i)out[6+i]=bytes_[offset+i];
        return true;
    }
};
inline bool loadSample(Store& store){
    MiniCapture::Buffer buffer;
    const auto r=MiniCanFragments::sample();
    for(uint32_t i=1;i<=8;++i)
        if(!buffer.push(i*10,r.identifier,r.extended,r.bytes.data(),r.length))return false;
    return buffer.seal()&&store.load(buffer);
}
}
