// Mica's reduced-order training world. Coordinates in bodyHeight/13 units.
// Batch ABI: independent lanes, one action per 18 desktop ticks.
#include <stdint.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#include <stddef.h>

enum { MAX_SILK=16 };
typedef struct { float x,y,dx,dy; } Strand;
typedef struct {
    uint32_t rng, visited, silk;
    int age, face, cargo, caught_in_web, trapped, delay, family;
    float x,y,vx,vy,w,h,fx,fy,dx,dy,hx,hy,left,right,shelf;
    int count, cooldown;
    Strand lines[MAX_SILK];
} Lane;

size_t lane_size(void) { return sizeof(Lane); }
int inputs(void) { return 32; }
int outputs(void) { return 16; }
static float uniform(Lane *s) {
    uint32_t x=s->rng;
    x^=x<<13; x^=x>>17; x^=x<<5;
    s->rng=x;
    return (x>>8)*0x1p-24f;
}
static float bound(float x,float lo,float hi) { return fminf(hi,fmaxf(lo,x)); }
static float clip(float x) { return bound(x,-1,1); }
static unsigned cell(Lane *s,float x,float y) {
    return 1u<<((int)bound(x*8/s->w,0,7)+8*(int)bound(y*4/s->h,0,3));
}
// A dock casts toward anticipated traffic until the first screen edge or
// shelf. The bit mask measures coverage only. It cannot catch a fly.
static int bridge(Lane *s,float tx,float ty) {
    if(s->count>=MAX_SILK || s->cooldown)return 0;
    float x=s->x,y=s->y;
    if(s->face==3 && y!=s->shelf)y=s->h;
    if(s->face==2)y=0;
    if(s->face==-1)x=0;
    if(s->face==1)x=s->w;
    float dx=tx-x,dy=ty-y;
    if((s->face==3 && dy>=-4)||(s->face==2 && dy<=4)||
       (s->face==1 && dx>=-4)||(s->face==-1 && dx<=4))return 0;
    float t=fminf(dx==0?INFINITY:(dx>0?s->w-x:-x)/dx,
                  dy==0?INFINITY:(dy>0?s->h-y:-y)/dy);
    if(dy!=0 && s->shelf>0) {
        float k=(s->shelf-y)/dy, px=x+k*dx;
        if(k>0 && k<t && px>=s->left && px<=s->right)t=k;
    }
    dx*=t; dy*=t;
    float length=sqrtf(dx*dx+dy*dy);
    if(length<40)return 0;
    for(int i=0;i<s->count;i++) {
        Strand p=s->lines[i];
        float a=x-p.x,b=y-p.y;
        if((fabsf(a)+fabsf(b)<32 && fabsf(a+dx-p.dx)+fabsf(b+dy-p.dy)<32) ||
           (fabsf(a-p.dx)+fabsf(b-p.dy)<32 && fabsf(a+dx)+fabsf(b+dy)<32))return 0;
    }
    s->lines[s->count++]=(Strand){x,y,dx,dy};
    for(int j=0;j<=16;j++)s->silk|=cell(s,x+dx*j/16,y+dy*j/16);
    s->cooldown=16+(int)(length/24);
    return 1;
}
static int snag(Lane *s,float x,float y) {
    float dx=s->fx-x,dy=s->fy-y;
    float first=2;
    for(int i=0;i<s->count;i++) {
        Strand p=s->lines[i];
        float det=dx*p.dy-dy*p.dx;
        if(fabsf(det)<1e-6f)continue;
        float a=p.x-x,b=p.y-y;
        float t=(a*p.dy-b*p.dx)/det,u=(a*dy-b*dx)/det;
        if(t>=0 && t<=1 && u>=0 && u<=1)first=fminf(first,t);
    }
    if(first>1)return 0;
    s->fx=x+first*dx; s->fy=y+first*dy;
    return 1;
}
static void spawn(Lane *s) {
    s->fx=20+uniform(s)*(s->w-40);
    s->fy=20+uniform(s)*(s->h-40);
    s->dx=180*uniform(s)-90; s->dy=120*uniform(s)-60;
    s->trapped=0;
}
static void start(Lane *s,uint32_t seed) {
    *s=(Lane){.rng=seed?seed:1};
    s->w=480+uniform(s)*640; s->h=s->w*(.49f+.21f*uniform(s));
    s->family=(int)(uniform(s)*4);
    s->left=s->w*(.08f+.36f*uniform(s));
    s->right=s->left+.39f*s->w;
    s->shelf=s->family?s->h*(.35f+.42f*uniform(s)):-200;
    s->hx=s->x=20+uniform(s)*(s->w-40);
    s->hy=s->y=s->h-6.5f;
    s->face=3;
    spawn(s);
    if(s->family==1) s->delay=24;
    if(s->family==2) {
        s->x=(s->left+s->right)*.5f; s->y=s->shelf;
        bridge(s,s->w*.5f,0);
    }
    if(s->family==3) {
        s->fx=s->x; s->fy=s->y-64; s->hx=s->w-s->x;
    }
    s->visited=cell(s,s->x,s->y);
}
static void target(Lane *s,float *x,float *y) {
    if(s->cargo) { *x=s->hx; *y=s->hy; }
    else if(s->delay) { *x=s->w*.5f; *y=s->h*.5f; }
    else { *x=s->fx+.16f*s->dx; *y=s->fy+.16f*s->dy; }
}
static void observe(Lane *s,float *o) {
    float tx,ty; target(s,&tx,&ty);
    float x=tx-s->x,y=ty-s->y;
    float l=s->x-11.5f,r=s->w-11.5f-s->x,u=s->y-6.5f,d=s->h-6.5f-s->y;
    if(s->x>=s->left && s->x<=s->right && s->y<=s->shelf) d=s->shelf-s->y;
    int visible=!s->delay&&!s->cargo;
    float v[32]={
        clip(x/300),clip(y/240),clip(x/48),clip(y/48),
        clip(s->vx/389.4f),clip(s->vy/680),s->face==3,s->face==-1,s->face==1,s->face==2,
        clip(l/95),clip(r/95),clip(u/105),clip(d/105),clip(fminf(l,u)/85),clip(fminf(r,u)/85),
        visible,visible?s->dx/180:0,visible?s->dy/180:0,s->trapped,s->cargo,
        s->cargo,1,clip(__builtin_popcount(s->silk)/24.f),
        s->x/s->w,s->y/s->h,clip(s->w/1200),clip(s->h/800),
        !!(s->silk&cell(s,s->x,s->y)),s->family!=0,!visible&&!s->cargo,s->age/960.f
    };
    memcpy(o,v,sizeof v);
}
static float advance(Lane *s,int a,float *events) {
    float tx,ty; target(s,&tx,&ty);
    float x=tx-s->x,y=ty-s->y,old=sqrtf(x*x+y*y);
    int dir=(x<0?-1:1)*((a<8 && (a&1))?-1:1);
    float reward=-.002f;
    if(s->cooldown)s->cooldown--;
    if(a==15) dir=s->x<s->w*.5f?1:-1;
    if(s->face) {
        s->vx=s->vy=0;
        if(a>=6 && a<=11) {
            float t=a==9?.15f:a==10?.32f:.55f;
            s->vx=a>=9?bound(x/t,-389.4f,389.4f):dir*389.4f*(a==8?.48f:1);
            s->vy=a>=9?bound(y/t-505*t,-680,680):(a==8?-374:-680);
            if(s->face==2)s->vy=fabsf(s->vy);
            if(abs(s->face)==1)s->vx=-s->face*fmaxf(45,fabsf(s->vx));
            s->face=0;
            reward-=.008f;
        } else if(a==13 && !s->cargo) {
            uint32_t old_mask=s->silk;
            float lead=s->delay?0:.65f;
            if(!s->trapped && bridge(s,tx+lead*s->dx,ty+lead*s->dy)) {
                reward+=.04f*__builtin_popcount(s->silk&~old_mask)-.015f; events[0]++;
            } else reward-=.006f;
        } else if(a!=12) {
            if(abs(s->face)==1)s->vy=(a==4||a==5|| ((a<2||a>=14)&&y>0))?177:-177;
            else s->vx=dir*177;
        }
    }
    // Four swept substeps per decision. A ledge only supports from above.
    for(int j=0;j<4;j++) {
        float prev=s->y;
        s->x+=s->vx/32;
        if(!s->face)s->vy+=1010.f/32;
        s->y+=s->vy/32;
        int over=s->x>=s->left&&s->x<=s->right;
        if(s->x<11.5f || s->x>s->w-11.5f) {
            s->face=s->x<11.5f?-1:1;
            s->x=bound(s->x,11.5f,s->w-11.5f); s->vx=0;
        }
        // A corner can cross both boundaries in one substep.
        if(s->y<6.5f) {
            s->face=2; s->y=6.5f; s->vy=0;
        } else if(s->y>s->h-6.5f || (over&&prev<=s->shelf&&s->y>=s->shelf&&s->vy>0)) {
            s->face=3; s->y=fminf(s->h-6.5f,over&&prev<=s->shelf?s->shelf:s->h); s->vy=0;
        } else if(s->face==3 && s->y==s->shelf&&!over)s->face=0;
        if(!s->cargo&&!s->delay&&!s->trapped) {
            float ox=s->fx,oy=s->fy;
            s->fx+=s->dx/32; s->fy+=s->dy/32;
            if(s->fx<6||s->fx>s->w-6)s->dx*=-1;
            if(s->fy<6||s->fy>s->h-6)s->dy*=-1;
            if(snag(s,ox,oy)) {
                s->trapped=1; s->dx=s->dy=0; reward+=.55f; events[1]++;
            }
        }
        float dx=(s->cargo?s->hx:s->fx)-s->x,dy=(s->cargo?s->hy:s->fy)-s->y;
        if(!s->delay && dx*dx+dy*dy<225) {
            if(s->cargo) {
                reward+=2+s->caught_in_web*5; events[3]++; events[4]+=s->caught_in_web;
                s->cargo=0; s->delay=12+(int)(uniform(s)*48);
            } else {
                s->caught_in_web=s->trapped; s->trapped=0; s->cargo=1;
                reward+=1; events[2]++;
            }
            break;
        }
    }
    unsigned bit=cell(s,s->x,s->y);
    if(!(s->visited&bit)){s->visited|=bit; reward+=.04f; events[5]++;}
    x=tx-s->x; y=ty-s->y;
    if(!s->delay)reward+=.003f*(old-sqrtf(x*x+y*y));
    if(s->delay&&!--s->delay)spawn(s);
    return reward;
}
void batch(Lane *lanes,int n,const int32_t *actions,float *obs,float *reward,
           uint8_t *done,float *events,uint32_t seed,int reset,int threads) {
    #pragma omp parallel for schedule(static) num_threads(threads) if(threads>1)
    for(int i=0;i<n;i++) {
        Lane *s=lanes+i;
        if(reset) {
            start(s,seed+0x9e3779b9u*(i+1u));
            reward[i]=done[i]=0;
        } else {
            reward[i]=advance(s,actions[i],events+6*i);
            done[i]=++s->age>=960;
            if(done[i])start(s,s->rng);
        }
        observe(s,obs+32*i);
    }
}
