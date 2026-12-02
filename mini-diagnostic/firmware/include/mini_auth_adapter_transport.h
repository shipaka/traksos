#pragma once
#include "mini_auth_ble_framing.h"
#include "mini_confirmed_heartbeat.h"

namespace MiniAuthBle {
// One connection, serialized access. An outbound message must be pulled
// completely before accepting another request. No ECU operations.
class AdapterTransport {
public:
    enum class Phase { Closed, Hello, PhoneProof, Heartbeat, Finished };
    AdapterTransport()=default;
    AdapterTransport(const AdapterTransport&)=delete;
    AdapterTransport& operator=(const AdapterTransport&)=delete;
    void start(uint32_t now,const MiniAuth::Id& id){
        close();id_=id;started_=now;last_=now;phase_=Phase::Hello;
        receiver_=Receiver(Kind::Hello,now);
    }
    void close(){
        session_.close();receiver_.cancel();out_.fill(0);
        outSize_=0;outIndex_=0;receiving_=false;phase_=Phase::Closed;beats_=0;captures_=0;
    }
    Phase phase()const{return phase_;}
    bool tick(uint32_t now){
        if(phase_==Phase::Closed)return false;
        // Final page remains readable briefly after session key erasure. No more requests.
        if(phase_==Phase::Finished){
            if(uint32_t(now-last_)>=2000u){close();return false;}
            return true;
        }
        if(uint32_t(now-last_)>=0x80000000u||
           (phase_!=Phase::Heartbeat&&uint32_t(now-started_)>=10000u)||
           (outSize_&&uint32_t(now-outStarted_)>=2000u)||
           (receiving_&&!receiver_.tick(now))){close();return false;}
        last_=now;
        session_.tick(now);
        if(phase_==Phase::Heartbeat&&!session_.open()){close();return false;}
        return true;
    }
    template<class Fresh,class AuthSign,class HeartbeatSign>
    bool accept(uint32_t now,const uint8_t* bytes,std::size_t count,Fresh fresh,AuthSign auth,HeartbeatSign mac){
        if(!tick(now)||phase_==Phase::Finished||outSize_||!bytes||count!=20){close();return false;}
        // Each of the first two heartbeats must be followed by its full capture.
        if(phase_==Phase::Heartbeat&&(beats_>=3||beats_!=captures_)){close();return false;}
        if(!receiving_){
            receiver_=Receiver(expected(),now);
            receiving_=true;
        }
        Frame f{};for(std::size_t i=0;i<f.size();++i)f[i]=bytes[i];
        const auto state=receiver_.accept(f,now);
        if(state==State::Failed){close();return false;}
        if(state==State::More)return true;
        Body body{};std::size_t size=0;
        if(!receiver_.take(now,body,size)){close();return false;}
        receiving_=false;
        bool ok=false;
        if(phase_==Phase::Hello&&size==48){
            MiniAuth::Id claimed{};MiniAuth::Nonce phone{},adapter{};
            MiniAuth::Tag proof{};
            for(std::size_t i=0;i<16;++i)claimed[i]=body[i];
            for(std::size_t i=0;i<32;++i)phone[i]=body[16+i];
            if(claimed==id_&&fresh(adapter)&&session_.begin(now,id_,phone,adapter,auth,proof)){
                for(std::size_t i=0;i<16;++i)out_[i]=id_[i];
                for(std::size_t i=0;i<32;++i){out_[16+i]=adapter[i];out_[48+i]=proof[i];}
                publish(Kind::AdapterProof,now);phase_=Phase::PhoneProof;ok=true;
            }
        }else if(phase_==Phase::PhoneProof&&size==32){
            MiniAuth::Tag proof{},confirmation{};
            for(std::size_t i=0;i<32;++i)proof[i]=body[i];
            if(session_.confirm(now,proof,auth,confirmation)){
                for(std::size_t i=0;i<32;++i)out_[i]=confirmation[i];
                publish(Kind::Confirm,now);phase_=Phase::Heartbeat;ok=true;
            }
        }else if(phase_==Phase::Heartbeat&&size==39){
            MiniHeartbeat::Frame request{},reply{};
            for(std::size_t i=0;i<39;++i)request[i]=body[i];
            if(session_.accept(now,request,mac)&&session_.next(now,mac,reply)){
                for(std::size_t i=0;i<39;++i)out_[i]=reply[i];
                publish(Kind::AdapterHeartbeat,now);++beats_;ok=true;
            }
        }
        body.fill(0);
        if(!ok)close();
        return ok;
    }
    template<class Sign>
    bool pullCapture(uint32_t now,uint8_t kind,uint8_t index,Sign sign,Frame& frame){
        frame.fill(0);
        if(!tick(now)||phase_!=Phase::Heartbeat||receiving_){close();return false;}
        if(!outSize_){
            const auto expectedKind=captures_==0?Kind::CanCapture:Kind::KlineCapture;
            if(index!=0||captures_>=2||beats_!=captures_+1||kind!=static_cast<uint8_t>(expectedKind)){
                close();return false;
            }
            MiniAuthCapture::Packet packet{};std::size_t size=0;
            const auto captureKind=captures_==0?MiniAuthCapture::Kind::Can:MiniAuthCapture::Kind::Kline;
            if(!session_.capture(now,captureKind,captures_+1,sign,packet,size)||size!=length(expectedKind)||size>out_.size()){
                close();return false;
            }
            for(std::size_t i=0;i<size;++i)out_[i]=packet[i];
            publish(expectedKind,now);++captures_;
        }
        return pull(now,kind,index,frame);
    }
    // A selector identifies exactly the next outbound page. A duplicate,
    // premature or wrong-type selector closes the entire session.
    bool pull(uint32_t now,uint8_t kind,uint8_t index,Frame& frame){
        frame.fill(0);
        if(!tick(now)||!outSize_||kind!=static_cast<uint8_t>(outKind_)||index!=outIndex_||
           !encode(outKind_,out_.data(),outSize_,outIndex_,frame)){close();return false;}
        ++outIndex_;
        if(outIndex_==(outSize_+15)/16){
            const bool finished=outKind_==Kind::AdapterHeartbeat&&beats_==3&&captures_==2;
            out_.fill(0);outSize_=0;outIndex_=0;
            if(finished){session_.close();phase_=Phase::Finished;last_=now;}
        }
        return true;
    }
private:
    Kind expected()const{
        return phase_==Phase::Hello?Kind::Hello:phase_==Phase::PhoneProof?Kind::PhoneProof:Kind::PhoneHeartbeat;
    }
    void publish(Kind kind,uint32_t now){
        outKind_=kind;outSize_=length(kind);outIndex_=0;outStarted_=now;
    }
    MiniAuth::ConfirmedHeartbeat session_;
    MiniAuth::Id id_{};
    Receiver receiver_{Kind::Hello,0};
    Body out_{};
    Kind outKind_=Kind::AdapterProof;
    std::size_t outSize_=0,outIndex_=0;
    uint32_t started_=0,last_=0,outStarted_=0;
    Phase phase_=Phase::Closed;
    bool receiving_=false;
    uint32_t beats_=0,captures_=0;
};
}
