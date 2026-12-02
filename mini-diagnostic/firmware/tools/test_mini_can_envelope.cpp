#include "../include/mini_can_envelope.h"
#include <cassert>
using namespace MiniCanEnvelope;
int main(){
    Record r;
    r.sequence=1;r.millis=10;r.identifier=0x18FECA03;r.extended=true;r.length=8;
    r.bytes={{0,255,157,0,3,1,255,255}};
    Wire wire;
    assert(encode(r,wire));
    const Wire golden={{84,67,1,1,8,0,1,0,0,0,10,0,0,0,3,202,254,24,0,255,157,0,3,1,255,255,75,164}};
    assert(wire==golden);
    Record result;
    assert(decode(wire.data(),wire.size(),result));
    assert(result.sequence==r.sequence && result.millis==r.millis && result.identifier==r.identifier && result.bytes==r.bytes);
    wire[19]^=1;assert(!decode(wire.data(),wire.size(),result));
    assert(result.sequence==0);
    r.extended=false;assert(!encode(r,wire));
    r.identifier=0x7E8;r.length=1;assert(encode(r,wire));assert(decode(wire.data(),wire.size(),result));
    wire[20]=1;const auto c=crc(wire.data(),26);wire[26]=uint8_t(c);wire[27]=uint8_t(c>>8);
    assert(!decode(wire.data(),wire.size(),result));
}
