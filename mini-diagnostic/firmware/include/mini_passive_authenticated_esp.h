#pragma once
#include "mini_passive_authenticated.h"
#include <mbedtls/md.h>
namespace MiniPassive { namespace AuthenticatedWindow {
inline bool sign(const MiniAuth::Tag& key,const uint8_t* bytes,std::size_t n,MiniAuth::Tag& tag){
    tag.fill(0);
    if(!bytes||n<=header||n>header+LocalCapture::capacity)return false;
    const auto* md=mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
    if(!md)return false;
    mbedtls_md_context_t ctx;mbedtls_md_init(&ctx);
    const bool ok=mbedtls_md_setup(&ctx,md,1)==0
        &&mbedtls_md_hmac_starts(&ctx,key.data(),key.size())==0
        &&mbedtls_md_hmac_update(&ctx,reinterpret_cast<const uint8_t*>(domain),sizeof(domain))==0
        &&mbedtls_md_hmac_update(&ctx,bytes,n)==0
        &&mbedtls_md_hmac_finish(&ctx,tag.data())==0;
    mbedtls_md_free(&ctx);if(!ok)tag.fill(0);return ok;
}
}}
