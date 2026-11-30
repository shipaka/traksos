#pragma once
#include "mini_capture_buffer.h"

// Export only a sealed, loss-free window. Caller provides a bounded sink.
// No filesystem, BLE, serial or CAN I/O in this module.
namespace MiniCaptureBinary {
constexpr size_t headerSize=10;
using Header=std::array<uint8_t,headerSize>;
inline Header header(size_t count){
    Header h{{0x54,0x57,1,0,uint8_t(count),uint8_t(count>>8),0,0,0,0}};
    const auto c=MiniCanEnvelope::crc(h.data(),8);
    h[8]=uint8_t(c);h[9]=uint8_t(c>>8);return h;
}
template<class Sink>
bool write(const MiniCapture::Buffer& buffer,Sink&& sink){
    if(!buffer.ready()||buffer.observed()>MiniCapture::capacity)return false;
    const auto h=header(buffer.observed());
    if(!sink(h.data(),h.size()))return false;
    for(size_t i=0;i<buffer.observed();++i){
        const auto* r=buffer.record(i);
        if(!r||!sink(r->data(),r->size()))return false;
    }
    return true;
}
}
