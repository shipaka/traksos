#pragma once
#include "mini_passive_supervisor.h"

// Driver contract for an isolated RX-only engineering fixture. No concrete
// GPIO/PHY implementation. A hardware watchdog must independently force off.
namespace MiniPassive {
enum class ReadKind:uint8_t { None, Can, Kline };
struct Read {
    ReadKind kind=ReadKind::None;
    uint32_t identifier=0;
    bool extended=false;
    uint8_t count=0;
    std::array<uint8_t,MiniKline::chunkSize> bytes{};
};
struct StopEvidence {
    Counters counters{};
    bool driverStopped=false;
    bool cutoffVerified=false;
};
class RxBackend {
public:
    virtual ~RxBackend()=default;
    // A failed call is terminal. Do not synthesize evidence from requested pins.
    virtual bool evidence(Evidence& out)=0;
    virtual bool startReceive(Route route,Counters& initial)=0;
    virtual bool counters(Counters& out)=0;
    // At most one observation; no blocking read or hidden queue drain.
    virtual bool poll(Read& out)=0;
    // Stop input and establish independent verified boundary. A driver delete
    // or an empty software queue alone must not set cutoffVerified.
    virtual bool stopReceive(StopEvidence& out)=0;
    // Must be idempotent and safe even after a partially failed start.
    virtual void emergencyOff()=0;
};

class Runner {
public:
    explicit Runner(RxBackend& backend):backend_(backend){}
    Runner(const Runner&)=delete;
    Runner& operator=(const Runner&)=delete;
    ~Runner(){if(active_)abort();}
    bool begin(Route route,uint32_t now){
        if(used_)return false;
        used_=true;active_=true;
        backend_.emergencyOff();
        Evidence e{};
        if(!backend_.evidence(e)||!supervisor_.begin(route,now,e))return abort();
        return true;
    }
    bool step(uint32_t now){
        if(!active_)return false;
        Evidence e{};
        if(!backend_.evidence(e)||!supervisor_.advance(now,e))return abort();
        if(supervisor_.state()==State::Isolate){
            if(!supervisor_.readyToSelect(now,e))return supervisor_.state()==State::Isolate?true:abort();
            if(!supervisor_.requestSelect(now,e))return abort();
            Counters c{};
            if(!backend_.startReceive(supervisor_.route(),c)||!backend_.evidence(e)||
                !supervisor_.selected(now,e,c))return abort();
            return true;
        }
        if(supervisor_.state()!=State::Receive)return abort();
        Counters before{},after{};
        if(!backend_.counters(before)||!supervisor_.observe(now,e,before))return abort();
        Read read{};
        if(!backend_.poll(read)||!backend_.evidence(e)||!backend_.counters(after))return abort();
        if(!supervisor_.observe(now,e,after))return abort();
        switch(read.kind){
            case ReadKind::None:return read.count==0?true:abort();
            case ReadKind::Can:
                if(read.count>8||!supervisor_.can(now,e,after,read.identifier,read.extended,read.bytes.data(),read.count))return abort();
                return true;
            case ReadKind::Kline:
                if(read.count>read.bytes.size()||!supervisor_.kline(now,e,after,read.bytes.data(),read.count))return abort();
                return true;
        }
        return abort();
    }
    bool finish(uint32_t now){
        if(!active_)return false;
        Evidence e{};Counters c{};
        if(!backend_.evidence(e)||!backend_.counters(c)||!supervisor_.requestCutoff(now,e,c))return abort();
        StopEvidence stop{};
        if(!backend_.stopReceive(stop)||!backend_.evidence(e)||
            !supervisor_.stopped(now,e,stop.counters,stop.driverStopped,stop.cutoffVerified))return abort();
        // Confirming stop is the final operation. Any successful record is local
        // evidence only, not a permission or proof of vehicle compatibility.
        active_=false;return true;
    }
    void cancel(){if(active_)abort();}
    State state()const{return supervisor_.state();}
    Failure failure()const{return supervisor_.failure();}
    bool txAllowed()const{return false;}
    const MiniCapture::Buffer* canResult()const{return supervisor_.canResult();}
    const MiniKline::Buffer* klineResult()const{return supervisor_.klineResult();}
private:
    bool abort(){backend_.emergencyOff();supervisor_.cancel();active_=false;return false;}
    RxBackend& backend_;
    Supervisor supervisor_;
    bool used_=false,active_=false;
};
}
