#pragma once
#include "mini_heartbeat_session.h"
#include <mbedtls/md.h>

namespace MiniHeartbeat {
inline bool sign(const std::array<uint8_t,32>& key,const Header& h,MiniAuth::Tag& tag){
    tag.fill(0);
    std::array<uint8_t,sizeof(domain)+7> input{};
    std::size_t i=0;
    for(char c:domain)input[i++]=static_cast<uint8_t>(c);
    for(uint8_t b:h)input[i++]=b;
    const auto* md=mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
    if(!md||mbedtls_md_hmac(md,key.data(),key.size(),input.data(),input.size(),tag.data())!=0){
        tag.fill(0);return false;
    }
    return true;
}
}
