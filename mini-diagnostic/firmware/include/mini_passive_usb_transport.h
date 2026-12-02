#pragma once
#include "mini_auth_ble_framing.h"
#include "mini_passive_page_channel.h"

// USB-only synthetic bench orchestration. No physical driver is instantiated.
// A new instance is required for every connection.
namespace MiniPassive {
class UsbTransport {
public:
    enum class Phase { Hello, Proof, Beat, Local, Download, Finished, Closed };
    UsbTransport(PassiveSession& session,PageChannel& pages,ObservationSource& source,
        const MiniAuth::Id& id):session_(session),pages_(pages),source_(source),id_(id),
        started_(source.now()),receiver_(MiniAuthBle::Kind::Hello,started_){}
    ~UsbTransport(){close();}
    UsbTransport(const UsbTransport&)=delete;
    UsbTransport& operator=(const UsbTransport&)=delete;
    Phase phase()const{return phase_;}
    void close(){session_.disconnect();pages_.close();receiver_.cancel();body_.fill(0);
        outSize_=0;phase_=Phase::Closed;}
    bool tick(){
        const auto now=source_.now();
        if(phase_==Phase::Closed)return false;
        if(phase_==Phase::Finished)return true;
        if(phase_==Phase::Download){if(!pages_.tick()){close();return false;}return true;}
        if(uint32_t(now-started_)>=10000u||(receiving_&&!receiver_.tick(now))||
            (outSize_&&uint32_t(now-outAt_)>=2000u)){close();return false;}
        if(phase_!=Phase::Hello&&!session_.tick()){close();return false;}
        return true;
    }
    template<class Fresh,class AuthSign,class BeatSign>
    bool input(const uint8_t* bytes,std::size_t n,Fresh fresh,AuthSign auth,BeatSign mac){
        using namespace MiniAuthBle;
        if(!tick()||outSize_||!bytes||n!=20||
           (phase_!=Phase::Hello&&phase_!=Phase::Proof&&phase_!=Phase::Beat)){close();return false;}
        const auto now=source_.now();
        if(!receiving_){
            receiver_=Receiver(phase_==Phase::Hello?Kind::Hello:phase_==Phase::Proof?Kind::PhoneProof:Kind::PhoneHeartbeat,now);
            receiving_=true;
        }
        Frame f{};for(std::size_t i=0;i<f.size();++i)f[i]=bytes[i];
        const auto state=receiver_.accept(f,now);
        if(state==MiniAuthBle::State::Failed){close();return false;}
        if(state==MiniAuthBle::State::More)return true;
        Body in{};std::size_t size=0;
        if(!receiver_.take(now,in,size)){close();return false;}
        receiving_=false;bool ok=false;
        if(phase_==Phase::Hello&&size==48){
            MiniAuth::Id claimed{};MiniAuth::Nonce phone{},adapter{};MiniAuth::Tag tag{};
            for(std::size_t i=0;i<16;++i)claimed[i]=in[i];
            for(std::size_t i=0;i<32;++i)phone[i]=in[16+i];
            if(claimed==id_&&fresh(adapter)&&session_.beginAuth(id_,phone,adapter,auth,tag)){
                for(std::size_t i=0;i<16;++i)body_[i]=id_[i];
                for(std::size_t i=0;i<32;++i){body_[16+i]=adapter[i];body_[48+i]=tag[i];}
                publish(Kind::AdapterProof,now);phase_=Phase::Proof;ok=true;
            }
        }else if(phase_==Phase::Proof&&size==32){
            MiniAuth::Tag tag{},confirm{};for(std::size_t i=0;i<32;++i)tag[i]=in[i];
            if(session_.confirm(tag,auth,confirm)){
                for(std::size_t i=0;i<32;++i)body_[i]=confirm[i];
                publish(Kind::Confirm,now);phase_=Phase::Beat;ok=true;
            }
        }else if(phase_==Phase::Beat&&size==39){
            MiniHeartbeat::Frame request{},reply{};
            for(std::size_t i=0;i<39;++i)request[i]=in[i];
            if(session_.heartbeat(request,mac,reply)){
                for(std::size_t i=0;i<39;++i)body_[i]=reply[i];
                publish(Kind::AdapterHeartbeat,now);phase_=Phase::Local;ok=true;
            }
        }
        in.fill(0);if(!ok)close();return ok;
    }
    bool authSelect(const uint8_t* bytes,std::size_t n){
        if(!tick()||!bytes||n!=2||staged_||!outSize_||bytes[0]!=static_cast<uint8_t>(kind_)||bytes[1]!=index_){
            close();return false;
        }
        staged_=true;return true;
    }
    bool authRead(MiniAuthBle::Frame& out){
        out.fill(0);
        if(!tick()||!staged_||!MiniAuthBle::encode(kind_,body_.data(),outSize_,index_,out)){
            close();return false;
        }
        staged_=false;++index_;
        if(index_==(outSize_+15)/16){body_.fill(0);outSize_=0;}
        return true;
    }
    bool localReady()const{return phase_==Phase::Local&&outSize_==0;}
    template<class Sign>
    bool publishLocal(LocalCapture& scratch,AuthenticatedWindow::Packet& packet,Sign sign){
        if(!localReady()||!tick()||!pages_.publishLocal(session_,scratch,packet,true,sign)){close();return false;}
        phase_=Phase::Download;return true;
    }
    bool pageSelect(const uint8_t* bytes,std::size_t n){
        if(phase_!=Phase::Download||!pages_.select(bytes,n)){close();return false;}return true;
    }
    bool pageRead(PassivePages::Page& out){
        out.fill(0);
        if(phase_!=Phase::Download||!pages_.read(out)){close();return false;}
        if(out[5])phase_=Phase::Finished;
        return true;
    }
private:
    void publish(MiniAuthBle::Kind k,uint32_t now){kind_=k;outSize_=MiniAuthBle::length(k);index_=0;outAt_=now;staged_=false;}
    PassiveSession& session_;PageChannel& pages_;ObservationSource& source_;
    MiniAuth::Id id_;uint32_t started_,outAt_=0;
    MiniAuthBle::Receiver receiver_;
    MiniAuthBle::Body body_{};
    MiniAuthBle::Kind kind_=MiniAuthBle::Kind::AdapterProof;
    std::size_t outSize_=0,index_=0;
    bool receiving_=false,staged_=false;
    Phase phase_=Phase::Hello;
};
}
