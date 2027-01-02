/* Lamoo guard. Solana aligned ABI, loader v3, no realloc or CPI.
 * A successful release must immediately follow Meteora's SPL pool creation
 * in this transaction. A failing guard rolls back the whole transaction.
 */
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
typedef unsigned long u64;
#ifdef MAINNET
#include "mainnet/policy.h"
#else
#include "policy.h"
#endif
typedef struct { const u8 *ptr; u64 len; } Slice;
#define sol_sha256 ((u64(*)(const Slice*,u64,u8*))301243782UL)
#define sol_get_clock_sysvar ((u64(*)(void*))3580583913UL)
typedef struct { u8 signer,writable; u8 *key,*owner,*data; u64 *balance,len; } Account;
#define CHECK(x,c) do { if(!(x)) return c; } while (0)
#define SIZE 224
#define OPEN 1
#define STOPPED 2
#define LIVE 3
#define RETIRED 4
#define RESERVE 3000000UL
static const u8 tag[]="LAMOO_01";
static const u8 initialize[]={0x8c,0x55,0xd7,0xb0,0x66,0x36,0x68,0x4f};
#ifdef MAINNET
static const u8 prefix[]="https://lamoo.app/api/launch-meta?network=mainnet&id=";
#else
static const u8 prefix[]="https://lamoo.app/api/launch-meta?id=";
#endif
static const u8 alphabet[]="0123456789abcdef";

static inline u16 word(const u8 *v) { return v[0] | ((u16)v[1]<<8); }
static inline u32 size(const u8 *v) { return word(v) | ((u32)word(v+2)<<16); }
static inline u64 amount(const u8 *v) { return size(v) | ((u64)size(v+4)<<32); }
static inline void put(u8 *p,u64 i,u64 a) { *(u64*)(p+i)=a; }
static __attribute__((noinline)) int equal(const u8 *a,const u8 *b,u64 n) {
    for(u64 i=0;i<n;i++) if(a[i]!=b[i]) return 0;
    return 1;
}
static __attribute__((noinline)) void copy(u8 *out,const u8 *p,u64 n) {
    for (u64 i=0;i<n;i++) out[i]=p[i];
}
static inline int validText(const u8 *p,u64 n,int ticker) {
    for(u64 i=0;i<n;i++) {
        u8 c=p[i];
        if((c>='A' && c<='Z')||(c>='0' && c<='9')) continue;
        if(!ticker && ((c>='a' && c<='z')||c==' '||c=='-'||c=='.')) continue;
        return 0;
    }
    return 1;
}
static __attribute__((noinline)) int verified(const Account *c,u8 index) {
    #ifdef MAINNET
    if(index>=3 || !equal(c->owner,meteora,32) || c->len!=1048)return 0;
#else
    if(index>=3 || !equal(c->owner,meteora,32) || !equal(c->key,configs[index],32))return 0;
#endif
    Slice bytes={c->data,c->len};u8 digest[32];
    return !sol_sha256(&bytes,1,digest) && equal(digest,hashes[index],32);
}
#ifdef MAINNET
/* Only the operator can register a curve. Each slot can be set once, and
 * its entire DBC configuration must match the policy's pinned account bytes. */
static inline int slotMatches(const Account *dir,const Account *curve,const u8 *self,u8 index){
    return index<3 && dir->len==128 && equal(dir->key,directory,32)
        && equal(dir->owner,self,32) && equal(dir->data,policy,32)
        && equal(dir->data+32+32*index,curve->key,32);
}
#endif
/* The instructions account is produced by the runtime. Check the top-level
 * program, exact predecessor, ordered account roles and all metadata bytes. */
static __attribute__((noinline)) int bind(const Account *record,const Account *sys,const u8 *self
#ifdef MAINNET
    ,const u8 *config
#endif
) {
    if(!equal(sys->key,instructions,32) || sys->len<40)return 0;
    u8 *s=sys->data, *p=record->data;
    u64 idx=word(s+sys->len-2);
    if(!idx||idx>=word(s))return 0;
    u8 *cur=s+word(s+2+2*idx);
    if(!equal(cur+2+33*word(cur),self,32))return 0;
    const u8 *prev=s+word(s+2*idx);
    if(word(prev)!=16)return 0;
    const u8 *keys=prev+3, *prg=prev+2+16*33;
#ifndef MAINNET
    const u8 *config=configs[p[9]];
#endif
    if(!equal(prg,meteora,32)||!equal(keys,config,32)||!equal(keys+66,p+40,32))return 0;
    const u8 *d=prg+34;
    u64 n=p[136],t=p[137],k=sizeof(prefix)-1;
    if(word(prg+32)!=20+n+t+k+64 || !equal(d,initialize,8))return 0;
    if(size(d+8)!=n || !equal(d+12,p+138,n))return 0;
    if(size(d+12+n)!=t || !equal(d+16+n,p+170,t))return 0;
    const u8 *uri=d+20+n+t;
    if(size(uri-4)!=k+64 || !equal(uri,prefix,k))return 0;
    for(u64 i=0;i<32;i++){
        u8 x=record->key[i];
        if(uri[k+2*i]!=alphabet[x>>4]||uri[k+2*i+1]!=alphabet[x&15])return 0;
    }
    copy(p+72,keys+99,32);
    copy(p+104,keys+165,32);
    return 1;
}
u64 entrypoint(u8 *raw){
    u64 count=*(u64*)raw;
#ifdef MAINNET
    CHECK(count>=2 && count<=5,1);
    Account a[5];
#else
    CHECK(count>=2 && count<=4,1);
    Account a[4];
#endif
    u8 *b=raw+8;
    for(u64 i=0;i<count;i++) {
        CHECK(*b==255,2);
        a[i].signer=b[1];a[i].writable=b[2];
        a[i].key=b+8;a[i].owner=b+40;
        a[i].balance=(u64*)(b+72);a[i].len=*(u64*)(b+80);a[i].data=b+88;
        b=(u8*)(((u64)(b+88+a[i].len+10240)+7)&~7UL)+8;
    }
    u64 len=*(u64*)b;
    u8 *d=b+8,*self=d+len,*p=a[0].data;
#ifdef MAINNET
    if(len==2 && d[0]==5){
        CHECK(count==3 && d[1]<3 && a[0].len==128 && a[0].writable,22);
        CHECK(equal(a[0].owner,self,32) && equal(a[0].key,directory,32),23);
        CHECK(a[1].signer && equal(a[1].key,registrar,32) && verified(&a[2],d[1]),24);
        u8 *dest=p+32+32*d[1];
        for(u64 i=0;i<32;i++)CHECK(!dest[i],25);
        if(d[1]==0){ for(u64 i=0;i<32;i++)CHECK(!p[i],26);copy(p,policy,32); }
        else CHECK(equal(p,policy,32),27);
        copy(dest,a[2].key,32);
        return 0;
    }
#endif
    CHECK(len>=1 && a[0].writable && a[0].len==SIZE && equal(a[0].owner,self,32),3);
    CHECK(a[1].signer && a[1].writable,4);
    u64 clock[5];CHECK(!sol_get_clock_sysvar(clock),5);
    u64 now=clock[4];
    if(d[0]==OPEN){
#ifdef MAINNET
        CHECK(count==4 && a[0].signer && !amount(p) && len>=21,6);
        CHECK(slotMatches(&a[3],&a[2],self,d[1]),28);
#else
        CHECK(count==3 && a[0].signer && !amount(p) && len>=21,6);
#endif
        CHECK(d[1]<3 && d[2]<3 && d[3]<3 && d[4]<3 && d[5]<4,7);
        u64 secs=size(d+6),stake=amount(d+10),n=d[18],t=d[19];
        CHECK(secs>=60 && secs<=604800 && stake>=1000000 && stake<=1000000000,8);
        CHECK(*a[0].balance>=stake+RESERVE,9);
        CHECK(n>=1 && n<=32 && t>=1 && t<=10 && len==20+n+t,10);
        CHECK(validText(d+20,n,0) && validText(d+20+n,t,1),11);
#ifdef MAINNET
        CHECK(d[20]!=' ' && d[19+n]!=' ',29);
#endif
        CHECK(verified(&a[2],d[1]),12);
        copy(p,tag,8);copy(p+8,d,6);
        p[14]=masks[(((d[1]*3+d[2])*3+d[3])*3+d[4])*4+d[5]];
        put(p,16,now);put(p,24,now+secs);put(p,32,stake);
        copy(p+40,a[1].key,32);copy(p+192,policy,32);
        p[136]=n;p[137]=t;copy(p+138,d+20,n);copy(p+170,d+20+n,t);
        return 0;
    }
    CHECK(equal(p,tag,8) && p[8]==OPEN && equal(p+192,policy,32),13);
    u64 stake=amount(p+32);
    if(d[0]==STOPPED){
        CHECK(count==2 && len==2 && d[1]<4 && (p[14]&(1u<<d[1])),14);
        CHECK(!equal(a[1].key,p+40,32),15);
        p[15]=d[1]+1;copy(p+72,a[1].key,32);
    }else{
        CHECK(len==1 && (d[0]==LIVE||d[0]==RETIRED),16);
        CHECK(equal(a[1].key,p+40,32) && !p[14] && now>=amount(p+24),17);
        if(d[0]==LIVE){
#ifdef MAINNET
            CHECK(count==5 && slotMatches(&a[4],&a[2],self,p[9]) && verified(&a[2],p[9]),18);
            CHECK(bind(&a[0],&a[3],self,a[2].key),19);
#else
            CHECK(count==4 && verified(&a[2],p[9]),18);
            CHECK(bind(&a[0],&a[3],self),19);
#endif
        }else CHECK(count==2,20);
    }
    CHECK(*a[0].balance>=stake+RESERVE && *a[1].balance<=~0UL-stake,21);
    p[8]=d[0];put(p,184,now);
    *a[0].balance-=stake;*a[1].balance+=stake;
    return 0;
}
