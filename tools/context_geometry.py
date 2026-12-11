"""Features and box refinement shared by both context inference backends."""
import cv2
import numpy as np
from geometry_core import pooled
import geometry_accel

def visual_surround(image,gray,boxes):
    """Thin bands on both sides of each boundary distinguish panel edges from interior ink."""
    if not len(boxes):
        return np.empty((0,36),np.float32)
    x,y,xx,yy=boxes[:,:4].T.astype(int)
    w,h=gray.shape[1],gray.shape[0]
    pad=np.clip(np.rint(np.minimum(xx-x,yy-y)*.25),2,8).astype(int)
    # OpenCV operates on contiguous byte planes; the lookup table preserves the
    # same float32 normalization as converting each old channel individually.
    red,green,blue=cv2.split(image)
    saturation=cv2.max(cv2.max(red,green),blue)-cv2.min(cv2.min(red,green),blue)
    byte_channels=cv2.merge((gray,cv2.Canny(gray,26,82),saturation))
    channels=cv2.LUT(byte_channels,(np.arange(256)/255.).astype(np.float32))
    integ=cv2.integral(channels,sdepth=cv2.CV_64F)
    dims=np.array([w,h,w,h])
    def band(a,b,c,d):
        return pooled(integ,np.column_stack((a,b,c,d)).clip(0,dims))
    outer=[band(x,y-pad,xx,y),band(x,yy,xx,yy+pad),
           band(x-pad,y,x,yy),band(xx,y,xx+pad,yy)]
    inner=[band(x,y,xx,np.minimum(yy,y+pad)),band(x,np.maximum(y,yy-pad),xx,yy),
           band(x,y,np.minimum(xx,x+pad),yy),band(np.maximum(x,xx-pad),y,xx,yy)]
    return np.column_stack([*inner,*outer,*[np.abs(a-b) for a,b in zip(inner,outer)]]).astype(np.float32)


def relationships(boxes,prior):
    """Evidence for competing interpretations and for repeated rows or columns of similar controls."""
    if not len(boxes): return np.empty((0,16),np.float32)
    fast=geometry_accel.relations(boxes,prior)
    if fast is not None:
        return fast
    coords=boxes[:,:4].astype(np.float32)
    x,y,xx,yy=coords.T
    w,h=xx-x,yy-y
    area=w*h
    cx,cy=(x+xx)*.5,(y+yy)*.5
    controls=(prior[:,1]+prior[:,2])[None,:]
    weights=controls**2
    result=np.empty((len(boxes),16),np.float32)
    # Tile the query dimension. Reductions still visit every candidate in exactly
    # the same order, with much smaller working matrices on a dense screenshot.
    for start in range(0,len(boxes),96):
        sl=slice(start,start+96)
        ix=np.maximum(0,np.minimum(xx[sl,None],xx)-np.maximum(x[sl,None],x))
        iy=np.maximum(0,np.minimum(yy[sl,None],yy)-np.maximum(y[sl,None],y))
        inter=ix*iy
        both=inter/np.maximum(1,area[sl,None]+area-inter)
        inside=inter/area[sl,None]
        contains=inter/area
        size_ratio=area[None,:]/area[sl,None]
        width_ratio=w[None,:]/w[sl,None]
        height_ratio=h[None,:]/h[sl,None]
        masks=[
            (both>.35)&(both<.88),
            (inside>.90)&(size_ratio>1.3)&(size_ratio<6),
            (contains>.90)&(size_ratio<.76)&(size_ratio>.08),
            (inside>.93)&(size_ratio>=6),
            (contains>.90)&(size_ratio<=.08),
            (np.abs(cy[sl,None]-cy)<np.maximum(1.8,.18*h[sl,None]))&(height_ratio>.72)&(height_ratio<1.35)&(ix==0)&(np.abs(cx[sl,None]-cx)<220),
            (np.abs(x[sl,None]-x)<4)&(height_ratio>.65)&(height_ratio<1.55)&(iy==0)&(np.abs(cy[sl,None]-cy)<85),
            (np.abs(cx[sl,None]-cx)<np.maximum(3,.14*w[sl,None]))&(width_ratio>.72)&(width_ratio<1.4)&(iy==0)&(np.abs(cy[sl,None]-cy)<110),
        ]
        for k,mask in enumerate(masks):
            result[sl,2*k]=np.max(mask*controls,axis=1)
            result[sl,2*k+1]=np.log1p((mask*weights).sum(1))
    return result


def contextualize(image,boxes,features,gray,scores):
    prior=(scores[0]+scores[1])*.5
    rich=np.column_stack((features,*scores,visual_surround(image,gray,boxes),
                          relationships(boxes,prior))).astype(np.float32)
    return rich,np.log(prior.clip(.0001,1)).astype(np.float32)


def refine_boxes(boxes,offset, image_shape):
    corrected=boxes.copy()
    if not len(boxes): return corrected
    h,w=image_shape[:2]
    scale=(boxes[:,2:4]-boxes[:,:2])[:,[0,1,0,1]]
    coords=boxes[:,:4]+offset*scale
    corrected[:,:4]=np.rint(coords).clip(0,[w,h,w,h])
    invalid=np.any(corrected[:,2:4]<=corrected[:,:2],axis=1)
    corrected[invalid,:4]=boxes[invalid,:4]
    return corrected
