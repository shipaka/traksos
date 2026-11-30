#pragma once
#include "mini_auth_transcript.h"
#include <mbedtls/md.h>

// ESP32 mbedTLS reference helper. Caller must provision a unique 32-byte
// random secret securely and use hardware-generated fresh nonces. Unwired.
namespace MiniAuth {
inline bool proof(const std::array<uint8_t,32>& key,Role role,const Id& id,
                  const Nonce& phone,const Nonce& adapter,Tag& out){
    out.fill(0);
    const auto input=transcript(role,id,phone,adapter);
    const auto* md=mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
    if(!md)return false;
    if(mbedtls_md_hmac(md,key.data(),key.size(),input.data(),input.size(),out.data())!=0){
        out.fill(0);return false;
    }
    return true;
}
}
