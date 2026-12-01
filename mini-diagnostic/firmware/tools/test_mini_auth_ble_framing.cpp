#include "mini_auth_ble_framing.h"
#include <cassert>
int main(){
    using namespace MiniAuthBle;
    for(uint8_t kind=1;kind<=8;++kind){
        const auto k=static_cast<Kind>(kind);
        Body source{},out{};
        for(std::size_t i=0;i<length(k);++i)source[i]=static_cast<uint8_t>(i);
        Receiver r(k,0);
        Frame f{};
        const auto count=(length(k)+15)/16;
        for(std::size_t i=0;i<count;++i){
            assert(encode(k,source.data(),length(k),i,f));
            assert(r.accept(f,static_cast<uint32_t>(i))==(i+1==count?State::Complete:State::More));
        }
        std::size_t n=0;assert(r.take(static_cast<uint32_t>(count),out,n)&&n==length(k)&&out==source);
        assert(!r.take(static_cast<uint32_t>(count+1),out,n));
    }
    Body b{};Frame f{};
    assert(encode(Kind::PhoneHeartbeat,b.data(),39,1,f));
    Receiver wrong(Kind::PhoneHeartbeat,0);assert(wrong.accept(f,1)==State::Failed);
    Receiver late(Kind::PhoneHeartbeat,0);assert(!late.tick(500));
    Receiver dup(Kind::PhoneHeartbeat,0);
    assert(encode(Kind::PhoneHeartbeat,b.data(),39,0,f));
    assert(dup.accept(f,1)==State::More);assert(dup.accept(f,2)==State::Failed);
    Receiver pad(Kind::PhoneHeartbeat,0);
    assert(pad.accept(f,1)==State::More);
    assert(encode(Kind::PhoneHeartbeat,b.data(),39,1,f));assert(pad.accept(f,2)==State::More);
    assert(encode(Kind::PhoneHeartbeat,b.data(),39,2,f));f[19]=1;assert(pad.accept(f,3)==State::Failed);
}
