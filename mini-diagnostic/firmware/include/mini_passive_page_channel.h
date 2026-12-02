#pragma once
#include "mini_passive_pages.h"
#include "mini_passive_session.h"

// Connection-local callback boundary for a future separate GATT service.
// No remote start/finish or route selection. Allocate outside small stacks.
namespace MiniPassive {
class PageChannel {
public:
    explicit PageChannel(ObservationSource& source):source_(source){}
    PageChannel(const PageChannel&)=delete;
    PageChannel& operator=(const PageChannel&)=delete;
    ~PageChannel(){close();}
    template<class Sign>
    bool publishLocal(PassiveSession& session,LocalCapture& scratch,
        AuthenticatedWindow::Packet& packet,bool approved,Sign sign){
        if(used_){session.disconnect();scratch.clear();packet.clear();close();return false;}
        used_=true;
        if(!session.takeAuthenticated(scratch,packet,approved,sign)||
            !store_.load(packet,source_.now())){close();return false;}
        active_=true;return true;
    }
    // A selector may only stage one page. Reading it consumes it.
    bool select(const uint8_t* bytes,std::size_t n){
        if(!active_||pending_||!store_.pull(source_.now(),bytes,n,page_)){close();return false;}
        pending_=true;lastPage_=page_[5]==1;selectedAt_=source_.now();return true;
    }
    bool read(PassivePages::Page& out){
        out.fill(0);
        if(!tick()||!pending_){close();return false;}
        out=page_;page_.fill(0);pending_=false;
        if(lastPage_)close();
        return true;
    }
    bool tick(){
        if(!active_)return false;
        const auto now=source_.now();
        if(pending_&&uint32_t(now-selectedAt_)>=PassivePages::idleMs){close();return false;}
        // Store clears the packet after staging its final page. Allow only
        // that final staged read, within the same idle deadline.
        if(!lastPage_&&!store_.tick(now)){close();return false;}
        return true;
    }
    void close(){store_.close();page_.fill(0);pending_=false;lastPage_=false;active_=false;used_=true;}
    bool ready()const{return active_&&!pending_;}
    bool txAllowed()const{return false;}
private:
    ObservationSource& source_;
    PassivePages::Store store_;
    PassivePages::Page page_{};
    uint32_t selectedAt_=0;
    bool active_=false,used_=false,pending_=false,lastPage_=false;
};
}
