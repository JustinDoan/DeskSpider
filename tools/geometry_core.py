"""Screenshot proposals, feature extraction and collision geometry shared by training and inference."""
from dataclasses import dataclass
from time import perf_counter
from uuid import uuid4

import cv2
import numpy as np
from PIL import Image
from shape_refinement import refine_shapes, text_rows
import geometry_accel

@dataclass
class Sample:
    name: str
    image: np.ndarray
    boxes: np.ndarray


def iou(box, others):
    start = np.maximum(box[:2], others[:, :2])
    end = np.minimum(box[2:4], others[:, 2:4])
    intersection = np.maximum(0, end - start).prod(axis=1)
    area = (box[2:4] - box[:2]).prod()
    other_area = (others[:, 2:4] - others[:, :2]).prod(axis=1)
    return intersection / np.maximum(area + other_area - intersection, 1e-8)


SIZE = (960, 540)
MODES = ("solid", "enterable")
ASPECT_COUNTS = 5
cv2.setNumThreads(1)


def read_sample(path, metadata=None):
    with Image.open(path) as source:
        width,height = source.size
        if source.mode!="RGB":
            source = source.convert("RGB")
        ratio = min(SIZE[0]/width,SIZE[1]/height)
        scaled = max(1,round(width*ratio)),max(1,round(height*ratio))
        rgb = np.asarray(source if scaled==source.size else source.resize(scaled,Image.Resampling.BILINEAR))
    dx,dy = (SIZE[0]-scaled[0])//2, (SIZE[1]-scaled[1])//2
    if scaled != SIZE:
        rgb = cv2.copyMakeBorder(rgb,dy,SIZE[1]-scaled[1]-dy,dx,SIZE[0]-scaled[0]-dx,cv2.BORDER_REPLICATE)
    boxes = [] if metadata is None else [
        [box["x1"]*ratio+dx,box["y1"]*ratio+dy,box["x2"]*ratio+dx,box["y2"]*ratio+dy,MODES.index(box["mode"])]
        for box in metadata["labels"] if box["type"]=="box"
    ]
    name = path.name if metadata is None else metadata["filename"]
    return Sample(name,rgb,np.asarray(boxes,dtype=np.float32).reshape(-1,5)),(ratio,dx,dy,width,height)


def bounding_candidates(mask, source, minimum=5):
    result = []
    contours,_ = cv2.findContours(mask,cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
    for shape in contours:
        x,y,w,h = cv2.boundingRect(shape)
        if w<minimum or h<4 or w*h<32:
            continue
        fill = min(1,cv2.contourArea(shape)/(w*h))
        if fill < .08 and (w*h > 140 or w/h < 1.1):
            continue
        result.append((x,y,x+w,y+h,source,.14 + .74*fill + .12*min(1,(w*h/1500)**.5)))
    return result


def glyph_candidates(gray, edge, low_edge, layout_edge, cache=None):
    height,width = gray.shape
    masks = []
    def glyph_mask(input_mask):
        components = cv2.connectedComponentsWithStats(input_mask,8)[2][1:]
        x,y,w,h,area = components.T
        valid=(w>=1)&(w<=24)&(h>=3)&(h<=30)&(area>=3)&(area<=220)&(h>=w*.31)
        locations = np.zeros((height,width),dtype=np.uint8)
        for x,y,w,h,_ in components[valid].tolist():
            locations[y:y+h,x:x+w] = 255
        return locations
    for i,input_mask in enumerate((edge,low_edge,layout_edge)):
        masks.append(glyph_mask(input_mask) if cache is None else cache.evaluate(("glyph",i),input_mask,glyph_mask))
    glyphs = cv2.bitwise_or(cv2.bitwise_or(masks[0],masks[1]),masks[2])
    if cache is not None:
        return cache.evaluate("runs",glyphs,join_glyphs)
    return join_glyphs(glyphs)


def join_glyphs(glyphs):
    height,width=glyphs.shape
    collected = []
    for gap in (3,8,15,23):
        grouped = cv2.morphologyEx(glyphs,cv2.MORPH_CLOSE,np.ones((2,gap),np.uint8))
        shapes,_ = cv2.findContours(grouped,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_SIMPLE)
        for shape in shapes:
            x,y,w,h = cv2.boundingRect(shape)
            if w < max(8,gap-2) or h < 5 or h>38 or w < h*.95:
                continue
            glyph_roi = glyphs[max(0,y-1):min(height,y+h+1),x:x+w]
            pixels = cv2.countNonZero(glyph_roi)
            if pixels<14:
                continue
            gx,gy,gw,gh = cv2.boundingRect(glyph_roi)
            left,right = x+gx,x+gx+gw
            top,bottom = max(0,y-1)+gy,max(0,y-1)+gy+gh
            if right-left < 7:
                continue
            coverage = min(.75,pixels/max(1,(right-left)*(bottom-top)))
            collected.append((left,top,right,bottom,3,.4+coverage*.5+.02*min(gap,12)))
    return collected


def select_unique(candidates, ordered, threshold, limit):
    """Use the existing stable priority order for compiled greedy IoU suppression."""
    if not len(ordered) or limit<=0:
        return candidates[ordered[:0]]
    rectangles = candidates[ordered, :4].astype(np.int32)
    rectangles[:, 2:] -= rectangles[:, :2]
    kept=geometry_accel.select(rectangles,threshold,limit)
    if kept is not None:
        return candidates[ordered[kept]]
    # Greedy suppression only considers earlier, higher priority boxes. Once a
    # prefix supplies limit survivors, the remaining input cannot change them.
    size = min(len(ordered),2*limit)
    while True:
        kept = cv2.dnn.NMSBoxes(rectangles[:size].tolist(),list(range(size,0,-1)),0.,threshold)
        if len(kept)>=limit or size==len(ordered):
            return candidates[ordered[np.asarray(kept,dtype=int).ravel()[:limit]]]
        size = min(len(ordered),2*size)



def paragraph_candidates(text_boxes):
    """Link baseline-aligned text runs into visible multi-line phrases and paragraphs."""
    runs = [box for box in text_boxes if box[4] == 3 and box[2]-box[0] >= 24]
    if not runs:
        return np.empty((0,6),np.float32)
    matrix = np.asarray(runs,dtype=np.float32)
    # Prefer a full line over overlapping shorter pieces from another glyph gap.
    order = np.argsort(-(matrix[:,2]-matrix[:,0]),kind="stable")
    runs = sorted(select_unique(matrix,order,.55,260).tolist(),key=lambda box:box[1])
    blocks = []
    for i,(left,top,right,bottom,*_) in enumerate(runs):
        height = bottom-top
        x1,x2,y2 = left,right,bottom
        for x,y,xx,yy,*_ in runs[i+1:]:
            gap = y-y2
            if gap > max(9,height*.95):
                break
            if gap < 0 or abs(x-left)>max(5,height*.5) or not .53*height < yy-y < height*1.55:
                continue
            if min(right,xx)-max(left,x) < min(16,(right-left)*.5):
                continue
            x1,x2,y2 = min(x1,x),max(x2,xx),yy
            if y2-top > height*7.3:
                break
            blocks.append((x1,top,x2,y2,4,.53))
    if not blocks:
        return np.empty((0,6),np.float32)
    raw=np.array(blocks,dtype=np.float32)
    return select_unique(raw,np.arange(len(raw)),.84,75)


class ProposalCache:
    '''Keep the last exact binary input for each independent contour pass.'''
    def __init__(self):
        self.entries={}

    def evaluate(self,key,mask,operation):
        prev=self.entries.get(key)
        if prev is not None and np.array_equal(mask,prev[0]):
            return prev[1]
        result=operation(mask)
        self.entries[key]=(mask,result)
        return result


def propose(image, paragraphs=False, cache=None):
    gray = cv2.cvtColor(image,cv2.COLOR_RGB2GRAY)
    # Intensity thresholds create full-frame islands on empty and gradient wallpapers.
    # Require some local contrast before asking the selector to rank those islands.
    if (cv2.norm(image[:,1:], image[:,:-1], cv2.NORM_INF) <= 2 and
            cv2.norm(image[1:], image[:-1], cv2.NORM_INF) <= 2):
        return np.empty((0,6),dtype=np.float32),gray
    smooth = cv2.GaussianBlur(gray,(3,3),0)
    edge = cv2.Canny(gray,46,114,L2gradient=True)
    low = cv2.Canny(gray,15,42,L2gradient=True)
    layout = cv2.Canny(smooth,8,25,L2gradient=True)
    close = cv2.morphologyEx(low,cv2.MORPH_CLOSE,np.ones((3,5),np.uint8))
    close_long = cv2.morphologyEx(layout,cv2.MORPH_CLOSE,np.ones((3,12),np.uint8))
    def contours(key,mask,source,minimum=5):
        if cache is None:
            return bounding_candidates(mask,source,minimum)
        return cache.evaluate(key,mask,lambda m:bounding_candidates(m,source,minimum))
    boxes = contours("edge",edge,0) + contours("low",low,0) + contours("close",close,1) + contours("layout",close_long,1)
    for level in (18,42,85,135,190,229):
        binary = cv2.threshold(gray,level,255,cv2.THRESH_BINARY)[1]
        # Contours of both foreground islands and their holes.
        boxes.extend(contours(level,binary,2,minimum=9))
    boxes.extend(glyph_candidates(gray,edge,low,layout,cache))
    # Distinct text lines can form a single headline or menu entry.
    text_boxes = [box for box in boxes if box[4] == 3 and 15 <= box[2]-box[0] <= 410]
    text_boxes = sorted(text_boxes,key=lambda box:(box[1],box[0]))
    for i,top in enumerate(text_boxes):
        for bottom in text_boxes[i+1:]:
            gap = bottom[1]-top[3]
            if gap > 10:
                break
            if 1 <= gap and abs(top[0]-bottom[0])<=5 and .39<=(bottom[2]-bottom[0])/(top[2]-top[0])<=1.62:
                boxes.append((min(top[0],bottom[0]),top[1],max(top[2],bottom[2]),bottom[3],4,.38))
    if not boxes:
        return np.empty((0,6),dtype=np.float32),gray
    matrix = np.array(boxes,dtype=np.float32)
    cols = np.arange(len(matrix))
    # Preserve opportunities from each detector before merging near-identical boxes.
    selected = []
    for source,limit in enumerate((265,185,235,310,95)):
        subset = cols[matrix[:,4]==source]
        order = subset[np.argsort(-matrix[subset,5],kind="stable")]
        selected.append(select_unique(matrix,order,.87,limit))
    if paragraphs:
        selected.append(paragraph_candidates(text_boxes))
    return np.vstack(selected),gray


def pooled(integral,boxes):
    x1,y1,x2,y2 = boxes.T
    total = integral[y2,x2] - integral[y1,x2] - integral[y2,x1] + integral[y1,x1]
    pixels = np.maximum(1,(x2-x1)*(y2-y1))
    if total.ndim == 2:
        pixels = pixels[:,None]
    return total/pixels


def clip(boxes,width,height):
    return boxes.clip(0,np.array([width,height,width,height]))


def feature_matrix(image,gray,proposals,cache=None):
    h,w = gray.shape
    boxes = proposals[:,:4].astype(np.int32)
    count = len(boxes)
    if not count:
        return np.empty((0,FEATURES),np.float32)
    sizes = boxes[:,2:] - boxes[:,:2]
    centers = (boxes[:,:2]+boxes[:,2:]) / 2
    dimensions = sizes / [w,h]
    source = np.eye(ASPECT_COUNTS,dtype=np.float32)[proposals[:,4].astype(int)]
    area = sizes.prod(1)
    x1,y1,x2,y2 = boxes.T
    neighbors=geometry_accel.counts(boxes)
    if neighbors is not None:
        containers,children,adjacent=neighbors
    else:
        # Query in strips to keep dense pages' pairwise temporary arrays in cache.
        containers = np.empty(count,dtype=int)
        children = np.empty(count,dtype=int)
        adjacent = np.empty(count,dtype=int)
        for start in range(0,count,64):
            sl=slice(start,start+64)
            shared_w = np.maximum(0,np.minimum(x2[sl,None],x2)-np.maximum(x1[sl,None],x1))
            shared_h = np.maximum(0,np.minimum(y2[sl,None],y2)-np.maximum(y1[sl,None],y1))
            intersects=shared_w*shared_h
            containers[sl]=np.count_nonzero((intersects>.88*area[sl,None])&(area[None,:]>1.35*area[sl,None]),axis=1)
            children[sl]=np.count_nonzero((intersects>.88*area[None,:])&(area[sl,None]>1.35*area[None,:]),axis=1)
            adjacent[sl]=np.count_nonzero((intersects==0)&
                (np.abs(centers[sl,None,1]-centers[None,:,1])<sizes[sl,None,1]*.8)&
                (np.abs(centers[sl,None,0]-centers[None,:,0])<sizes[sl,None,0]*1.6),axis=1)
    pad = np.clip(np.minimum(sizes[:,0],sizes[:,1])*.12,2,9).astype(int)
    inner = boxes + pad[:,None]*[1,1,-1,-1]
    inner[:,2:] = np.maximum(inner[:,2:],inner[:,:2]+1)
    outer = clip(boxes+pad[:,None]*[-1,-1,1,1],w,h)
    roi_features=local_features if cache is None else cache.measure
    local=roi_features(image,gray,boxes,inner,outer)
    return np.column_stack((source,proposals[:,5],centers/[w,h],np.log(dimensions),np.log(sizes[:,0]/sizes[:,1]),
                            np.log1p(containers),np.log1p(children),np.log1p(adjacent),local)).astype(np.float32)


def local_features(image,gray,boxes,inner,outer):
    h,w=gray.shape
    count=len(boxes)
    gray_float = gray.astype(np.float32)/255
    texture = (np.abs(cv2.Sobel(gray_float,cv2.CV_32F,1,0))
               + np.abs(cv2.Sobel(gray_float,cv2.CV_32F,0,1)))
    integral = lambda x: cv2.integral(x,sdepth=cv2.CV_64F)
    stats=geometry_accel.color_stats(image,inner,outer)
    if stats is None:
        rgb=image.astype(np.float32)/255
        color=integral(rgb)
        mean,shade,squared=pooled(color,inner),pooled(color,outer),pooled(integral(rgb*rgb),inner)
    else:
        mean,shade,squared=stats
    std = np.sqrt(np.maximum(0,squared-mean*mean))
    activity = integral((texture>.29).astype(np.float32))
    energy = integral(texture)
    nx,ny,fx,fy = boxes.T
    stripes = [
        np.array([nx,ny-2,fx,ny+2]).T,np.array([nx,fy-2,fx,fy+2]).T,
        np.array([nx-2,ny,nx+2,fy]).T,np.array([fx-2,ny,fx+2,fy]).T,
    ]
    borders = np.stack([pooled(energy,clip(stripe,w,h)) for stripe in stripes],1)
    context = np.stack([cv2.resize(gray[y1:y2,x1:x2], (12,6), interpolation=cv2.INTER_AREA)
                        for x1,y1,x2,y2 in outer]).reshape(count,-1)/255.
    visual_patch = np.stack([cv2.resize(texture[y1:y2,x1:x2],(12,6),interpolation=cv2.INTER_AREA)
                             for x1,y1,x2,y2 in boxes]).reshape(count,-1)
    return np.column_stack((mean,shade,std,pooled(activity,inner),pooled(activity,outer),pooled(energy,inner),
                            borders,context,visual_patch)).astype(np.float32)


class PixelFeatureCache:
    # All local features read within the padded box plus a three-pixel Sobel/stripe halo.
    # Global neighbor counts and proposal confidence always come from the new frame.
    def __init__(self):
        self.image=None
        self.index={}

    def measure(self,image,gray,boxes,inner,outer):
        keys=list(map(tuple,boxes.tolist()))
        local=None
        if self.image is not None and image.shape==self.image.shape:
            changed=cv2.bitwise_not(cv2.inRange(cv2.absdiff(image,self.image),(0,0,0),(0,0,0)))
            if cv2.countNonZero(changed)<changed.size*.3:
                l,t,r,b=clip(outer+[-3,-3,3,3],gray.shape[1],gray.shape[0]).T
                integral=cv2.integral(changed,sdepth=cv2.CV_32S)
                clean=(integral[b,r]-integral[t,r]-integral[b,l]+integral[t,l])==0
                old=np.array([self.index.get(k,-1) for k in keys])
                reuse=clean & (old>=0)
                if reuse.any():
                    local=np.empty((len(keys),self.local.shape[1]),np.float32)
                    local[reuse]=self.local[old[reuse]]
                    dirty=~reuse
                    if dirty.any():
                        crops=outer[dirty]
                        x,y=np.maximum(0,crops[:,:2].min(axis=0)-3)
                        r,b=np.minimum(gray.shape[::-1],crops[:,2:].max(axis=0)+3)
                        origin=np.array([x,y,x,y])
                        local[dirty]=local_features(image[y:b,x:r],gray[y:b,x:r],boxes[dirty]-origin,
                                                    inner[dirty]-origin,crops-origin)
        if local is None:
            local=local_features(image,gray,boxes,inner,outer)
        self.image=image
        self.local=local
        self.index={k:i for i,k in enumerate(keys)}
        return local


FEATURES = 174


def suppress(boxes,probabilities,limit=220):
    if len(boxes)==0:
        return np.zeros((0,6),dtype=np.float32)
    mode = probabilities[:,1:].argmax(1)
    confidence = 1-probabilities[:,0]
    candidates = np.column_stack((boxes[:,:4],mode,confidence)).astype(np.float32)
    order = np.argsort(-confidence,kind="stable")
    return select_unique(candidates,order,.69,limit)


def text_contrast(image,cache=None):
    gray=cv2.cvtColor(image,cv2.COLOR_RGB2GRAY)
    if cache:
        prior,residual=cache["contrast"]
        if prior.shape==gray.shape:
            x,y,w,h=cv2.boundingRect(cv2.absdiff(prior,gray))
            if w*h==0:
                return gray,residual
            if w*h<gray.size*.3:
                # Median radius five: changes affect the five-pixel halo, which
                # itself reads another five pixels when filtering an isolated ROI.
                left,top=max(0,x-10),max(0,y-10)
                right,bottom=min(gray.shape[1],x+w+10),min(gray.shape[0],y+h+10)
                roi=gray[top:bottom,left:right]
                update=cv2.subtract(roi,cv2.medianBlur(roi,11),dtype=cv2.CV_16S)
                a,t=max(0,x-5),max(0,y-5)
                c,b=min(gray.shape[1],x+w+5),min(gray.shape[0],y+h+5)
                residual=residual.copy()
                residual[t:b,a:c]=update[t-top:b-top,a-left:c-left]
                cache["contrast"]=(gray,residual)
                return gray,residual
    residual=cv2.subtract(gray,cv2.medianBlur(gray,11),dtype=cv2.CV_16S)
    if cache is not None:
        cache["contrast"]=(gray,residual)
    return gray,residual


def long_text_ledges(image,contrast=None):
    """Find narrow, high-contrast text lines across a quiet background."""
    gray,residual = text_contrast(image) if contrast is None else contrast
    result = []
    for sign in (1, -1):
        mask = np.uint8(sign * residual > 26)
        joined = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((2,8),np.uint8))
        for x,y,w,h,area in cv2.connectedComponentsWithStats(joined,8)[2][1:]:
            if w < 205 or not 5 <= h <= 15 or w/h < 25 or y < 4 or y+h+3 >= gray.shape[0]:
                continue
            ink = mask[y-1:y+h,x:x+w]
            if not .18 < ink.mean() < .68 or np.any(ink,axis=0).mean() < .7:
                continue
            # Repeated character strokes distinguish text from rules and solid chips.
            flips = np.count_nonzero(np.diff(ink,axis=1),axis=1)
            if np.median(flips) < w*.15:
                continue
            surround = np.concatenate((gray[y-4:y-2,x:x+w],gray[y+h+1:y+h+3,x:x+w]))
            if np.percentile(surround,90)-np.percentile(surround,10) > 16:
                continue
            result.append((x,y-1,x+w,y+h-1,0,.90))
    return result


class GeometryEngine:
    def process(self,sample):
        proposals,gray = propose(sample.image, self.paragraphs)
        descriptors = feature_matrix(sample.image,gray,proposals)
        return proposals,suppress(proposals,self.score(descriptors))

    def text_evidence(self,image,refine):
        contrast=text_contrast(image,getattr(self,"contrast_cache",None))
        ledges=long_text_ledges(image,contrast)
        rows=text_rows(*contrast) if refine else None
        return contrast,ledges,rows

    def scan(self,sample,refine):
        return self.process(sample)[1],self.text_evidence(sample.image,refine)

    def geometry(self,path,threshold=None,appearance=False,refine=True):
        started = perf_counter()
        sample,(ratio,x,y,width,height) = read_sample(path)
        boxes,(contrast,ledges,rows) = self.scan(sample,refine)
        limit = self.threshold if threshold is None else threshold
        shapes = []
        accepted = [b for b in boxes if b[5]>=limit]
        for line in ledges:
            if any(b[4]==0 and abs(b[1]-line[1])<5 and b[0]<=line[0]+9 and b[2]>=line[2]-9 for b in accepted):
                continue
            accepted.append(line)
        for x1,y1,x2,y2,mode,score in accepted:
            if score<limit:
                continue
            points = np.rint((np.array([x1,y1,x2,y2])-[x,y,x,y])/ratio).clip(0,[width,height,width,height]).astype(int)
            if points[2]-points[0]<3 or points[3]-points[1]<3:
                continue
            shapes.append(dict(zip(("x1","y1","x2","y2"),map(int,points)),id=str(uuid4()),type="box",
                               mode=MODES[int(mode)],sides=[],confidence=float(score)))
            if appearance:
                left,top,right,bottom = np.rint([x1,y1,x2,y2]).astype(int)
                patch = sample.image[top:bottom,left:right]
                thumbnail = cv2.resize(patch,(12,4),interpolation=cv2.INTER_AREA)
                shapes[-1]["appearance"] = thumbnail.tobytes().hex()
        if refine:
            shapes=refine_shapes(sample.image,(ratio,x,y,width,height),shapes,*contrast,cache=getattr(self,"surface_cache",None),rows=rows)
        return {"width":width,"height":height,"labels":shapes,"threshold":limit,"ms":round((perf_counter()-started)*1000,1)}
