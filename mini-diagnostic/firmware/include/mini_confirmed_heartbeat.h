#pragma once
#include <new>
#include "mini_auth_attempt.h"
#include "mini_heartbeat_session.h"
#include "mini_auth_capture.h"
#include "mini_passive_authenticated.h"

// Offline coordinator. Transport and provisioning are deliberately absent.
// No physical interface or command authorization.
namespace MiniAuth {
class ConfirmedHeartbeat {
public:
    ConfirmedHeartbeat()=default;
    ConfirmedHeartbeat(const ConfirmedHeartbeat&)=delete;
    ConfirmedHeartbeat& operator=(const ConfirmedHeartbeat&)=delete;
    ~ConfirmedHeartbeat(){close();}
    template<class Sign>
    bool begin(uint32_t now,const Id& id,const Nonce& phone,const Nonce& fresh,Sign sign,Tag& response){
        if(open_){close();response.fill(0);return false;}
        return attempt_.begin(now,id,phone,fresh,sign,response);
    }
    template<class Sign>
    bool confirm(uint32_t now,const Tag& phoneProof,Sign sign,Tag& confirmation){
        if(open_){close();confirmation.fill(0);return false;}
        if(!attempt_.finishWithKey(now,phoneProof,sign,confirmation,key_)){close();return false;}
        // Recreate state explicitly; no reuse of counters across handshakes.
        session_.~Session();
        new (&session_) MiniHeartbeat::Session(false,now);
        open_=true;return true;
    }
    template<class Sign>
    bool accept(uint32_t now,const MiniHeartbeat::Frame& frame,Sign sign){
        if(!open_)return false;
        const bool ok=session_.accept(now,frame,[&](const MiniHeartbeat::Header& h,Tag& tag){return sign(key_,h,tag);});
        if(!ok)close();
        return ok;
    }
    template<class Sign>
    bool next(uint32_t now,Sign sign,MiniHeartbeat::Frame& frame){
        frame.fill(0);
        if(!open_)return false;
        const bool ok=session_.next(now,[&](const MiniHeartbeat::Header& h,Tag& tag){return sign(key_,h,tag);},frame);
        if(!ok)close();
        return ok;
    }
    template<class Sign>
    bool capture(uint32_t now,MiniAuthCapture::Kind kind,uint32_t seq,Sign sign,MiniAuthCapture::Packet& out,std::size_t& size){
        tick(now);
        if(!open_){out.fill(0);size=0;return false;}
        const bool ok=MiniAuthCapture::seal(kind,seq,[&](const uint8_t* bytes,std::size_t n,Tag& tag){
            return sign(key_,bytes,n,tag);
        },out,size);
        if(!ok)close();
        return ok;
    }
    template<class Sign>
    bool sealPassive(uint32_t now,const MiniPassive::LocalCapture& raw,Sign sign,MiniPassive::AuthenticatedWindow::Packet& packet){
        packet.clear();tick(now);
        if(!open_)return false;
        const bool ok=MiniPassive::AuthenticatedWindow::seal(raw,[&](const uint8_t* bytes,std::size_t n,Tag& tag){
            return sign(key_,bytes,n,tag);
        },packet);
        if(!ok)close();
        return ok;
    }
    void tick(uint32_t now){attempt_.tick(now);if(open_&&!session_.tick(now))close();}
    void close(){
        attempt_.cancel();session_.close();open_=false;
        volatile uint8_t* p=key_.data();
        for(std::size_t i=0;i<key_.size();++i)p[i]=0;
    }
    bool open()const{return open_;}
    bool pending()const{return attempt_.pending();}
private:
    AdapterAttempt attempt_;
    MiniHeartbeat::Session session_{false,0};
    Tag key_{};
    bool open_=false;
};
}
