#pragma once
#include <array>
#include <cstdint>
#include <cstddef>

// Bounded raw RX observations. No transmit direction or inferred frame boundaries.
namespace MiniKline {
constexpr size_t capacity=128,chunkSize=32;
enum class Failure:uint8_t {None,Invalid,Overflow,Clock,DriverLoss,DriverError,Aborted};
struct Chunk {uint32_t millis=0;uint8_t size=0;std::array<uint8_t,chunkSize> bytes{};};
class Buffer {
    std::array<Chunk,capacity> rows_{};
    size_t count_=0;
    bool sealed_=false;
    Failure failure_=Failure::None;
public:
    bool fail(Failure f){if(failure_==Failure::None)failure_=f;return false;}
    bool writable()const{return !sealed_&&failure_==Failure::None;}
    bool push(uint32_t time,const uint8_t* bytes,size_t n){
        if(!writable())return fail(Failure::Aborted);
        if(!bytes||!n||n>chunkSize)return fail(Failure::Invalid);
        if(count_==capacity)return fail(Failure::Overflow);
        if(count_&&time<rows_[count_-1].millis)return fail(Failure::Clock);
        Chunk row{};row.millis=time;row.size=uint8_t(n);
        for(size_t i=0;i<n;++i)row.bytes[i]=bytes[i];
        rows_[count_++]=row;return true;
    }
    bool seal(){sealed_=true;return ready();}
    bool ready()const{return sealed_&&failure_==Failure::None;}
    Failure failure()const{return failure_;}
    size_t count()const{return count_;}
    const Chunk* row(size_t i)const{return ready()&&i<count_?&rows_[i]:nullptr;}
};
// Text interchange KLINE1. Output only on a sealed window; no private data
// filtering is claimed for a local raw capture. Caller owns the export sink.
template<class Sink>
bool writeText(const Buffer& b,Sink&& sink){
    if(!b.ready())return false;
    auto decimal=[&](uint32_t n){
        char digits[10];size_t count=0;do{digits[count++]=char('0'+n%10);n/=10;}while(n);
        while(count){const char c=digits[--count];if(!sink(&c,1))return false;}return true;
    };
    if(!sink("KLINE1 ",7)||!decimal(uint32_t(b.count()))||!sink(" 0 0 0\n",7))return false;
    constexpr char hex[]="0123456789ABCDEF";
    for(size_t i=0;i<b.count();++i){
        const auto* r=b.row(i);if(!r||!decimal(r->millis)||!sink(" ",1))return false;
        for(size_t j=0;j<r->size;++j){char h[2]={hex[r->bytes[j]>>4],hex[r->bytes[j]&15]};if(!sink(h,2))return false;}
        if(!sink("\n",1))return false;
    }
    return true;
}
}
