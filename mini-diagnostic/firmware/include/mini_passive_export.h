#pragma once
#include "mini_passive_supervisor.h"
#include "mini_capture_binary.h"

// Local, bounded engineering handoff. No transport, filesystem or command.
// Caller must allocate on appropriate storage; do not put this large object
// on a small ESP32 task stack. Raw observations may contain sensitive data.
namespace MiniPassive {
enum class LocalFormat:uint8_t { None, CanBinary, KlineText };
struct LocalCapture {
    static constexpr std::size_t maxCan=MiniCaptureBinary::headerSize+MiniCapture::capacity*MiniCanEnvelope::size;
    static constexpr std::size_t maxKline=32+MiniKline::capacity*(10+1+2*MiniKline::chunkSize+1);
    static constexpr std::size_t capacity=maxCan>maxKline?maxCan:maxKline;
    std::array<uint8_t,capacity> bytes{};
    std::size_t size=0;
    Route route=Route::Off;
    LocalFormat format=LocalFormat::None;
    void clear(){bytes.fill(0);size=0;route=Route::Off;format=LocalFormat::None;}
};
namespace LocalExport {
inline bool append(LocalCapture& out,const uint8_t* bytes,std::size_t n){
    if(!bytes||out.size>out.bytes.size()||n>out.bytes.size()-out.size)return false;
    for(std::size_t i=0;i<n;++i)out.bytes[out.size++]=bytes[i];
    return true;
}
inline bool can(Route route,const MiniCapture::Buffer* buffer,LocalCapture& out){
    out.clear();
    if((route!=Route::Iso11992&&route!=Route::Iso11898)||!buffer||!buffer->ready())return false;
    if(!MiniCaptureBinary::write(*buffer,[&](const uint8_t* p,std::size_t n){return append(out,p,n);})){
        out.clear();return false;
    }
    out.route=route;out.format=LocalFormat::CanBinary;return true;
}
inline bool kline(const MiniKline::Buffer* buffer,LocalCapture& out){
    out.clear();
    if(!buffer||!buffer->ready())return false;
    if(!MiniKline::writeText(*buffer,[&](const char* p,std::size_t n){
        return append(out,reinterpret_cast<const uint8_t*>(p),n);
    })){out.clear();return false;}
    out.route=Route::Kline;out.format=LocalFormat::KlineText;return true;
}
}
}
