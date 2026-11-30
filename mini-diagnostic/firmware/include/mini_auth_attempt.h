#pragma once
#include "mini_auth_transcript.h"

// Single-use adapter-side reference. A successful confirmation does not enable
// any interface. Caller must supply a trusted signer and fresh hardware nonce.
namespace MiniAuth {
class AdapterAttempt {
public:
    static constexpr uint32_t timeoutMs=10000;
    AdapterAttempt()=default;
    AdapterAttempt(const AdapterAttempt&)=delete;
    AdapterAttempt& operator=(const AdapterAttempt&)=delete;
    template<class Sign>
    bool begin(uint32_t now,const Id& id,const Nonce& phone,const Nonce& fresh,Sign sign,Tag& response){
        response.fill(0);
        if(pending_){cancel();return false;}
        if(!sign(Role::Adapter,id,phone,fresh,response)){response.fill(0);return false;}
        id_=id;phone_=phone;adapter_=fresh;started_=now;pending_=true;
        return true;
    }
    template<class Sign>
    bool finish(uint32_t now,const Tag& phoneProof,Sign sign,Tag& confirmation){
        confirmation.fill(0);
        if(!pending_ || uint32_t(now-started_)>=timeoutMs){cancel();return false;}
        Tag expected{};
        const bool ok=sign(Role::Phone,id_,phone_,adapter_,expected) && equalTag(expected,phoneProof)
            && sign(Role::Confirm,id_,phone_,adapter_,confirmation);
        expected.fill(0);
        cancel();
        if(!ok)confirmation.fill(0);
        return ok;
    }
    // Derive a separate heartbeat key only after checking the phone proof.
    template<class Sign>
    bool finishWithKey(uint32_t now,const Tag& phoneProof,Sign sign,Tag& confirmation,Tag& sessionKey){
        confirmation.fill(0);sessionKey.fill(0);
        if(!pending_ || uint32_t(now-started_)>=timeoutMs){cancel();return false;}
        Tag expected{};
        const bool ok=sign(Role::Phone,id_,phone_,adapter_,expected) && equalTag(expected,phoneProof)
            && sign(Role::Confirm,id_,phone_,adapter_,confirmation)
            && sign(Role::SessionKey,id_,phone_,adapter_,sessionKey);
        expected.fill(0);cancel();
        if(!ok){confirmation.fill(0);sessionKey.fill(0);}
        return ok;
    }
    void cancel(){pending_=false;id_.fill(0);phone_.fill(0);adapter_.fill(0);started_=0;}
    void tick(uint32_t now){if(pending_&&uint32_t(now-started_)>=timeoutMs)cancel();}
    bool pending()const{return pending_;}
private:
    Id id_{};
    Nonce phone_{},adapter_{};
    uint32_t started_=0;
    bool pending_=false;
};
}
