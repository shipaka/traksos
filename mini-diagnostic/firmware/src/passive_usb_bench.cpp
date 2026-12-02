// Synthetic USB bench only. No CAN/UART/relay/GPIO driver or vehicle access.
#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <Preferences.h>
#include <esp_system.h>
#include <mutex>
#include <memory>
#include "mini_passive_usb_transport.h"
#include "mini_auth_esp.h"
#include "mini_heartbeat_esp.h"
#include "mini_passive_authenticated_esp.h"

namespace {
using namespace MiniPassive;
constexpr char SERVICE[]="7e625a50-5721-4cde-a84b-9e5fd1287410";
constexpr char PASSIVE_INPUT_UUID[]="7e625a51-5721-4cde-a84b-9e5fd1287410";
constexpr char AUTH_SELECT[]="7e625a52-5721-4cde-a84b-9e5fd1287410";
constexpr char AUTH_PAGE[]="7e625a53-5721-4cde-a84b-9e5fd1287410";
constexpr char READY[]="7e625a54-5721-4cde-a84b-9e5fd1287410";
constexpr char SELECT[]="7e625a55-5721-4cde-a84b-9e5fd1287410";
constexpr char PAGE[]="7e625a56-5721-4cde-a84b-9e5fd1287410";
class SyntheticFixture final:public RxBackend,public ObservationSource{
public:
    uint32_t now()override{return millis();}
    bool sample(FixtureSample& s)override{s={++seq_,now(),150,true,true,true,true,false,mask_};return true;}
    bool cableVerified(Route r)override{return r==Route::Kline;}
    bool phyReviewed(Route r)override{return r==Route::Kline;}
    bool evidence(Evidence&)override{return false;}
    bool startReceive(Route r,Counters& c)override{if(r!=Route::Kline)return false;mask_=2;c=Counters{};return true;}
    bool counters(Counters& c)override{c=Counters{};return true;}
    bool poll(Read& r)override{
        r=Read{};
        if(!delivered_){r.kind=ReadKind::Kline;r.count=5;r.bytes[0]=0x81;r.bytes[1]=0xf1;r.bytes[2]=0x10;r.bytes[3]=0x5a;r.bytes[4]=0xdc;delivered_=true;}
        return true;
    }
    bool stopReceive(StopEvidence& s)override{mask_=0;s=StopEvidence{};s.driverStopped=true;s.cutoffVerified=true;return true;}
    void emergencyOff()override{mask_=0;}
private:
    uint32_t seq_=0;uint8_t mask_=0;bool delivered_=false;
};
SyntheticFixture fixture;
std::unique_ptr<PassiveSession> session;
std::unique_ptr<PageChannel> pages;
std::unique_ptr<UsbTransport> transport;
LocalCapture scratch;
AuthenticatedWindow::Packet packet;
MiniAuth::Id id{};MiniAuth::Tag secret{};
std::mutex guard;
unsigned links=0;
bool armed=false,approved=false,failed=true;
uint32_t localAt=0;
unsigned localStage=0;
void clear(){
    if(transport)transport->close();
    transport.reset();pages.reset();session.reset();scratch.clear();packet.clear();
    approved=false;failed=true;localStage=0;
}
bool credentials(){
    Preferences p;if(!p.begin("mini-auth",true))return false;
    bool ok=p.getBytesLength("id")==id.size()&&p.getBytesLength("key")==secret.size()
        &&p.getBytes("id",id.data(),id.size())==id.size()&&p.getBytes("key",secret.data(),secret.size())==secret.size();
    p.end();bool a=false,b=false;for(auto v:id)a|=v!=0;for(auto v:secret)b|=v!=0;
    if(!ok||!a||!b){secret.fill(0);return false;}return true;
}
class Events:public BLEServerCallbacks{
    void onConnect(BLEServer*) override{
        std::lock_guard<std::mutex> lock(guard);++links;BLEDevice::getAdvertising()->stop();
        clear();
        if(links!=1){armed=false;return;}
        approved=armed;armed=false;if(!approved)return;
        fixture=SyntheticFixture{};
        session.reset(new PassiveSession(fixture,fixture,{100,200,20}));
        pages.reset(new PageChannel(fixture));
        transport.reset(new UsbTransport(*session,*pages,fixture,id));failed=false;
    }
    void onDisconnect(BLEServer*) override{
        bool restart=false;{
            std::lock_guard<std::mutex> lock(guard);if(links)--links;clear();armed=false;restart=links==0;
        }if(restart)BLEDevice::startAdvertising();
    }
};
class Writes:public BLECharacteristicCallbacks{
public:
    explicit Writes(unsigned kind):kind_(kind){}
    void onWrite(BLECharacteristic* ch) override{
        const auto data=ch->getValue();std::lock_guard<std::mutex> lock(guard);
        if(failed||links!=1||!transport)return;
        const auto* p=reinterpret_cast<const uint8_t*>(data.data());bool ok=false;
        if(kind_==0){
            auto fresh=[](MiniAuth::Nonce& n){esp_fill_random(n.data(),n.size());return true;};
            auto auth=[](MiniAuth::Role r,const MiniAuth::Id& i,const MiniAuth::Nonce& a,const MiniAuth::Nonce& b,MiniAuth::Tag& t){
                return MiniAuth::proof(secret,r,i,a,b,t);
            };
            ok=transport->input(p,data.size(),fresh,auth,MiniHeartbeat::sign);
        }else if(kind_==1)ok=transport->authSelect(p,data.size());
        else ok=transport->pageSelect(p,data.size());
        if(!ok)clear();
    }
private:unsigned kind_;
};
class Reads:public BLECharacteristicCallbacks{
public:
    explicit Reads(unsigned kind):kind_(kind){}
    void onRead(BLECharacteristic* ch) override{
        std::lock_guard<std::mutex> lock(guard);
        if(kind_==1){
            uint8_t ready=0;
            if(!failed&&links==1&&transport&&transport->tick())
                ready=transport->phase()==UsbTransport::Phase::Download?1:0;
            ch->setValue(&ready,1);return;
        }
        std::array<uint8_t,20> value{};
        const bool ok=!failed&&links==1&&transport&&
            (kind_==0?transport->authRead(value):transport->pageRead(value));
        if(!ok)clear();
        ch->setValue(value.data(),value.size());
    }
private:unsigned kind_;
};
Events events;Writes input(0),authSelect(1),selectPage(2);Reads authRead(0),readyRead(1),pageRead(2);
}
void setup(){
    Serial.begin(115200);
    if(!credentials()){Serial.println("Passive USB bench disabled: no credentials");return;}
    BLEDevice::init("TrakSOS Passive USB Bench");
    auto* server=BLEDevice::createServer();server->setCallbacks(&events);
    auto* service=server->createService(BLEUUID(SERVICE),24);
    service->createCharacteristic(PASSIVE_INPUT_UUID,BLECharacteristic::PROPERTY_WRITE)->setCallbacks(&input);
    service->createCharacteristic(AUTH_SELECT,BLECharacteristic::PROPERTY_WRITE)->setCallbacks(&authSelect);
    service->createCharacteristic(AUTH_PAGE,BLECharacteristic::PROPERTY_READ)->setCallbacks(&authRead);
    service->createCharacteristic(READY,BLECharacteristic::PROPERTY_READ)->setCallbacks(&readyRead);
    service->createCharacteristic(SELECT,BLECharacteristic::PROPERTY_WRITE)->setCallbacks(&selectPage);
    service->createCharacteristic(PAGE,BLECharacteristic::PROPERTY_READ)->setCallbacks(&pageRead);
    service->start();BLEDevice::getAdvertising()->addServiceUUID(SERVICE);BLEDevice::startAdvertising();
    Serial.println("USB synthetic bench only. Send A on USB serial before connecting to approve one test.");
}
void loop(){
    {std::lock_guard<std::mutex> lock(guard);
        while(Serial.available()){if(Serial.read()=='A'&&links==0){armed=true;Serial.println("One synthetic test armed");}}
        if(!failed&&transport){
            if(!transport->tick())clear();
            else if(approved&&transport->localReady()){
                if(localStage==0){
                    if(!session->beginLocal(Route::Kline,true))clear();
                    else{localAt=millis();localStage=1;}
                }else if(localStage==1&&uint32_t(millis()-localAt)>=100){
                    if(!session->step())clear();else localStage=2;
                }else if(localStage==2){
                    if(!session->step())clear();else localStage=3;
                }else if(localStage==3){
                    if(!session->finishLocal()||!transport->publishLocal(scratch,packet,AuthenticatedWindow::sign))clear();
                    else{localStage=4;approved=false;}
                }
            }
        }
    }
    delay(10);
}
