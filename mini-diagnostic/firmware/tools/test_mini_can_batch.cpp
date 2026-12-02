#include "../include/mini_can_batch.h"
#include <cassert>
int main(){
    auto b=MiniCanBatch::sample();assert(b.ready());
    auto m=b.manifest();assert(m[2]==3 && m[3]==0);
    for(size_t i=0;i<6;i++){MiniCanFragments::Fragment f;assert(b.fragment(i,f));assert(f[1]==i%2 && f[2]==1+i/2);}
    auto r=MiniCanFragments::sample();r.sequence=4;
    assert(!b.push(r));assert(!b.ready());assert(b.manifest()[3]==1);
    MiniCanBatch::Buffer incomplete;
    assert(incomplete.push(MiniCanFragments::sample()));assert(!incomplete.seal());assert(!incomplete.ready());
    MiniCanBatch::Buffer gap;r.sequence=2;assert(!gap.push(r));assert(!gap.ready());
}
