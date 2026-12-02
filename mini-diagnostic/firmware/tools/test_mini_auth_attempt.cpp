#include "mini_auth_attempt.h"
#include <cassert>

// Fake signer tests state transitions only; never use as a cryptographic primitive.
int main(){
    using namespace MiniAuth;
    auto sign=[](Role role,const Id&,const Nonce& phone,const Nonce& adapter,Tag& tag){
        for(std::size_t i=0;i<tag.size();++i)tag[i]=uint8_t(static_cast<uint8_t>(role)^phone[i]^adapter[i]);
        return true;
    };
    AdapterAttempt a;
    Id id{};Nonce p{},n{};n[0]=42;
    Tag response{},proof{},ack{};
    assert(a.begin(100,id,p,n,sign,response)&&a.pending());
    assert(sign(Role::Phone,id,p,n,proof));
    assert(a.finish(101,proof,sign,ack)&&!a.pending());
    assert(ack[0]==(3^42));
    assert(!a.finish(102,proof,sign,ack)&&ack[0]==0);
    n[0]=43;
    assert(a.begin(200,id,p,n,sign,response));
    assert(!a.finish(201,proof,sign,ack)&&!a.pending());
    assert(a.begin(300,id,p,n,sign,response));
    assert(!a.begin(301,id,p,n,sign,response)&&!a.pending());
    assert(a.begin(400,id,p,n,sign,response));
    a.tick(10400);assert(!a.pending());
    assert(a.begin(0xfffffff0u,id,p,n,sign,response));
    assert(sign(Role::Phone,id,p,n,proof));
    assert(a.finish(10,proof,sign,ack));
    assert(a.begin(500,id,p,n,sign,response));a.cancel();assert(!a.finish(501,proof,sign,ack));
}
