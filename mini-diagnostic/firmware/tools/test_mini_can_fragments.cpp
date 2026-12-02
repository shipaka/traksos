#include "../include/mini_can_fragments.h"
#include <cassert>
int main(){
    auto r=MiniCanFragments::sample();
    MiniCanFragments::Pair parts;
    assert(MiniCanFragments::split(r,parts));
    MiniCanEnvelope::Wire w{};
    for(unsigned n=0;n<2;++n){
        assert(parts[n][0]==0x46 && parts[n][1]==n && parts[n][2]==1);
        for(unsigned i=0;i<14;++i)w[n*14+i]=parts[n][6+i];
    }
    MiniCanEnvelope::Record result;
    assert(MiniCanEnvelope::decode(w.data(),w.size(),result));
    assert(result.identifier==r.identifier && result.bytes==r.bytes);
    r.sequence=0;assert(!MiniCanFragments::split(r,parts));
}
