// Pairwise proposal features for the CPU detector. The output order and thresholds
// match the NumPy training implementation in geometry_core and context_geometry.
#include <stdint.h>
#include <math.h>

typedef struct { float l,t,r,b; } Box;
#define EXPORT __declspec(dllexport)
#define MIN(a,b) ((a)<(b)?(a):(b))
#define MAX(a,b) ((a)>(b)?(a):(b))

EXPORT void geometry_counts(const Box *boxes, int count, int32_t *out) {
    for (int i=0;i<count;i++) {
        Box a=boxes[i];
        double w=a.r-a.l,h=a.b-a.t,area=w*h;
        double cx=a.l+a.r,cy=a.t+a.b;
        int parents=0,children=0,adjacent=0;
        for (int j=0;j<count;j++) {
            Box b=boxes[j];
            float iw=MIN(a.r,b.r)-MAX(a.l,b.l),ih=MIN(a.b,b.b)-MAX(a.t,b.t);
            if(iw<=0 || ih<=0) {
                adjacent += fabs(cx-(b.l+b.r))<3.2*w && fabs(cy-(b.t+b.b))<1.6*h;
            } else {
                double other=(b.r-b.l)*(b.b-b.t),shared=iw*ih;
                parents += shared>.88*area && other>1.35*area;
                children += shared>.88*other && area>1.35*other;
            }
        }
        out[i*3]=parents;out[i*3+1]=children;out[i*3+2]=adjacent;
    }
}

// Keep maxima exact and use double accumulators for stable sums over many rows.
EXPORT void geometry_relations(const Box *boxes,const float *prior,int count,float *out) {
    for(int i=0;i<count;i++) {
        Box a=boxes[i];float w=a.r-a.l,h=a.b-a.t,area=w*h;
        float cx=(a.l+a.r)*.5f,cy=(a.t+a.b)*.5f;
        float peaks[8]={0};double sums[8]={0};
        for(int j=0;j<count;j++) {
            Box b=boxes[j];float bw=b.r-b.l,bh=b.b-b.t;
            float iw=MIN(a.r,b.r)-MAX(a.l,b.l),ih=MIN(a.b,b.b)-MAX(a.t,b.t);
            int mask=0;
            if(iw>0 && ih>0){
                float other=bw*bh,inter=iw*ih,both=inter/MAX(1.f,area+other-inter);
                float inside=inter/area,contains=inter/other,ratio=other/area;
                if(both>.35f && both<.88f)mask|=1;
                if(inside>.90f && ratio>1.3f && ratio<6)mask|=2;
                if(contains>.90f && ratio<.76f && ratio>.08f)mask|=4;
                if(inside>.93f && ratio>=6)mask|=8;
                if(contains>.90f && ratio<=.08f)mask|=16;
            } else {
                float dx=fabsf(cx-(b.l+b.r)*.5f),dy=fabsf(cy-(b.t+b.b)*.5f);
                float rh=bh/h,rw=bw/w;
                if(iw<=0 && dy<MAX(1.8f,.18f*h) && rh>.72f && rh<1.35f && dx<220)mask|=32;
                if(ih<=0 && fabsf(a.l-b.l)<4 && rh>.65f && rh<1.55f && dy<85)mask|=64;
                if(ih<=0 && dx<MAX(3.f,.14f*w) && rw>.72f && rw<1.4f && dy<110)mask|=128;
            }
            if(!mask)continue;
            float c=prior[j],c2=c*c;
            for(int k=0;mask;k++,mask>>=1)if(mask&1){peaks[k]=MAX(peaks[k],c);sums[k]+=c2;}
        }
        for(int k=0;k<8;k++){out[16*i+2*k]=peaks[k];out[16*i+2*k+1]=(float)log1p(sums[k]);}
    }
}

// Greedy suppression of ranked integer rectangles. Preserve OpenCV's float
// conversion at the distance-to-overlap boundary, including threshold ties.
EXPORT int geometry_select(const int32_t *rects, int count, float threshold, int limit, int32_t *kept) {
    int n=0;
    for (int i=0; i<count && n<limit; ++i) {
        const int32_t *a=rects+4*i;
        int j=0;
        for (; j<n; ++j) {
            const int32_t *b=rects+4*kept[j];
            int w=MIN(a[0]+a[2],b[0]+b[2])-MAX(a[0],b[0]);
            int h=MIN(a[1]+a[3],b[1]+b[3])-MAX(a[1],b[1]);
            double sum=(double)a[2]*a[3]+(double)b[2]*b[3];
            if (sum<=0) { if (threshold<1) break; continue; }
            if (w<=0 || h<=0) continue;
            double common=(double)w*h;
            float overlap=1.f-(float)(1.0-common/(sum-common));
            if (overlap>threshold) break;
        }
        if (j==n) kept[n++]=i;
    }
    return n;
}
