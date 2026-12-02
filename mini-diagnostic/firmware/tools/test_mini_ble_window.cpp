#include "../include/mini_ble_window.h"
#include <cassert>
#include <vector>
int main(){
    MiniBleWindow::Store s;assert(MiniBleWindow::loadSample(s));
    std::vector<uint8_t> bytes;
    for(unsigned i=0;i<MiniBleWindow::maxPages;i++){
        uint8_t command[]={0x57,1,uint8_t(i),uint8_t(i>>8)};
        MiniBleWindow::Page p;assert(s.select(command,4,p));
        assert(p[2]==command[2]&&p[3]==command[3]);
        bytes.insert(bytes.end(),p.begin()+6,p.begin()+6+p[4]);
        if(p[5])break;
    }
    assert(bytes.size()==10+8*28&&bytes[4]==8);
    uint8_t invalid[]={0x57,1,255,255};MiniBleWindow::Page page;
    assert(!s.select(invalid,4,page)&&page[0]==0);
}
