"""Refine accepted UI elements in the detector's 960 x 540 reference frame."""
from uuid import uuid4

import cv2
import numpy as np

from occluded_panels import near_bounds, recover_panels
from surface_context import decorative, preview_box


def panel_outline(image, bounds):
    x, y, r, b = bounds
    w, h = r-x, b-y
    if min(w, h) < 25 or x < 2 or y < 2 or r+2 >= image.shape[1] or b+2 >= image.shape[0]:
        return None
    # Work on a bounded grid. Three same-colored corners and two independent
    # transitions into a fourth are evidence for a flat panel with an occlusion.
    patch = cv2.resize(image[y:b, x:r], (40, 40), interpolation=cv2.INTER_AREA).astype(np.int16)
    corners = [np.median(patch[j:j+3, i:i+3], axis=(0, 1)) for i,j in [(3,3),(34,3),(3,34),(34,34)]]
    for odd in range(4):
        base = np.median([c for i,c in enumerate(corners) if i != odd], axis=0)
        if any(np.max(abs(c-base))>12 for i,c in enumerate(corners) if i!=odd):
            continue
        other = corners[odd]
        if np.max(abs(other-base)) < 28:
            continue
        flip_x, flip_y = not (odd%2), odd<2
        grid = patch[::-1 if flip_y else 1, ::-1 if flip_x else 1]
        missing = np.max(abs(grid-other),axis=2)<16
        col = np.where(missing[33:37].mean(axis=0)>.74)[0]
        row = np.where(missing[:,33:37].mean(axis=1)>.74)[0]
        if not len(col) or not len(row):
            continue
        u,v = int(col[0]),int(row[0])
        if not (6<=u<=31 and 6<=v<=31):
            continue
        rest = np.max(abs(grid-base),axis=2)<18
        if min(rest[2:v-1,2:38].mean(),rest[v+1:38,2:u-1].mean(),missing[v+1:38,u+1:38].mean())<.78:
            continue
        # An inset picture or button has a frame outside its corner. An open
        # notch shares color with the pixels immediately beyond the box.
        xx = x+int(w*(.12 if flip_x else .88))
        yy = y+int(h*(.12 if flip_y else .88))
        outside = [image[y-2 if flip_y else b+1,xx],image[yy,x-2 if flip_x else r+1]]
        if min(np.max(abs(c-other)) for c in outside)>16:
            continue
        # Recover pixel-aligned transitions from the original crop. The grid
        # gives a robust seed even with a single-pixel antialiased border.
        oriented=image[y:b,x:r][::-1 if flip_y else 1,::-1 if flip_x else 1].astype(np.int16)
        def transition(strip, guess):
            match=np.max(abs(strip-other),axis=2).mean(axis=0)<18
            candidates=np.flatnonzero(match & ~np.r_[False,match[:-1]])
            return int(candidates[np.argmin(abs(candidates-guess))]) if len(candidates) else guess
        cut_x=transition(oriented[int(.84*h):int(.92*h)],round(u*w/40))
        cut_y=transition(oriented[:,int(.84*w):int(.92*w)].transpose(1,0,2),round(v*h/40))
        u,v=round(1000*cut_x/w),round(1000*cut_y/h)
        if not (0<u<1000 and 0<v<1000):
            continue
        return [[1000-a if flip_x else a,1000-c if flip_y else c]
                for a,c in [(0,0),(1000,0),(1000,v),(u,v),(u,1000),(0,1000)]]
    return None


def split_overlap(image, bounds):
    """Resolve a detected union only when two flat surfaces explain its boundary."""
    x,y,r,b=bounds
    w,h=r-x,b-y
    if min(w,h)<45 or w*h>960*540*.45:
        return None
    crop=image[y:b,x:r]
    grid=cv2.resize(crop,(24,24),interpolation=cv2.INTER_NEAREST)
    palette,counts=np.unique(grid.reshape(-1,3),axis=0,return_counts=True)
    large=np.flatnonzero(counts>grid.shape[0]*grid.shape[1]*.13)
    if len(large)<2:
        return None
    colors=palette[large].astype(int)
    candidates=[]
    for color in colors:
        mask=cv2.inRange(crop,np.clip(color-10,0,255).astype(np.uint8),np.clip(color+10,0,255).astype(np.uint8))
        l,t,cw,ch=cv2.boundingRect(mask)
        if min(cw,ch)<22 or (cw>w-4 and ch>h-4):
            continue
        density=cv2.countNonZero(mask)/(cw*ch)
        candidates.append(((x+l,y+t,x+l+cw,y+t+ch),density))
    for back,density in candidates:
        if not .42<density<.96:
            continue
        outline=panel_outline(image,back)
        if outline is None:
            continue
        for front,fill in candidates:
            if fill<.96 or front==back:
                continue
            l,t,rr,bb=front
            # Check that the front rectangle covers the missing corner, sticks
            # out of it, and the two boxes together explain the original hit.
            a,c,e,g=back
            if not (l<a<rr<e or a<l<e<rr) or not (t<c<bb<g or c<t<g<bb):
                continue
            union=(min(l,a),min(t,c),max(rr,e),max(bb,g))
            if max(abs(i-j) for i,j in zip(bounds,union))>3:
                continue
            corner=(0 if l<a else 1000,0 if t<c else 1000)
            if list(corner) in outline:
                continue
            return back,outline,front
    return None


def text_rows(gray, residual=None):
    """Propose compact glyph rows against locally quiet backgrounds."""
    if residual is None:
        residual = gray.astype(np.int16) - cv2.medianBlur(gray, 11)
    rows = []
    kernel = np.ones((3, 13), np.uint8)
    for sign in (-1, 1):
        response = sign * residual
        ink = np.uint8(response > 16)
        joined = cv2.morphologyEx(ink, cv2.MORPH_CLOSE, kernel)
        for x, y, w, h, _ in cv2.connectedComponentsWithStats(joined, 8)[2][1:]:
            x, y, w, h = map(int, (x, y, w, h))
            if not 4 <= h <= 27 or w < max(15, h * 1.4) or y < 4 or y+h+2 >= len(gray):
                continue
            patch = ink[y:y+h,x:x+w]
            if not .12 < patch.mean() < .76 or np.count_nonzero(np.diff(patch, axis=1), axis=1).max() < max(5, w*.14):
                continue
            glyphs = cv2.connectedComponentsWithStats(patch, 8)[2][1:]
            full_height = (glyphs[:, 3] >= max(3, .48*h)) & (glyphs[:, 2] <= .95*h)
            if np.count_nonzero(full_height) < 3:
                continue
            margin = np.concatenate((gray[y-4:y-2,x:x+w], gray[y+h:y+h+2,x:x+w]))
            if np.percentile(margin, 90) - np.percentile(margin, 10) > 17:
                continue
            rows.append((x, y, x+w, y+h, sign, int(np.median(margin))))
    return sorted(rows, key=lambda row: row[1])


def row_fragments(box, rows):
    """Recognize a word or a two-line proposal inside confirmed text."""
    x,y,r,b=box
    if len(rows)<2 or r-x<18:
        return ()
    for i,row in enumerate(rows):
        l,t,right,bottom=row[:4]
        if abs(t-y)>3:
            continue
        if (abs(bottom-b)<=3 and x>=l-3 and r<=right+3 and
                r-x>=2*(b-y) and abs((bottom-t)-(b-y))<=4):
            return (i,)
        if i+1<len(rows):
            a,top,end,last=rows[i+1][:4]
            if (abs(last-b)<=3 and 0<=top-bottom<=13 and
                    abs(min(l,a)-x)<=3 and abs(max(right,end)-r)<=3):
                return (i,i+1)
    return ()


class SurfaceCache:
    """Reuse a local decision only if every input pixel in its footprint is unchanged."""
    def __init__(self):
        self.image=None
        self.results={}

    def begin(self,image):
        self.previous=self.results
        self.results={}
        self.changed=None
        if self.image is not None and self.image.shape==image.shape:
            mask=cv2.inRange(cv2.absdiff(image,self.image),(0,0,0),(0,0,0))
            if cv2.countNonZero(mask)>mask.size*.7:
                self.changed=cv2.integral(cv2.bitwise_not(mask),sdepth=cv2.CV_32S)
        self.image=image

    def check(self,fn,pixels,box,margin):
        key=(fn,box)
        if key in self.results:
            return self.results[key]
        if self.changed is not None and key in self.previous:
            x,y,r,b=box
            h,w=pixels.shape[:2]
            l=max(0,x-margin);t=max(0,y-margin)
            r=min(w,r+margin);b=min(h,b+margin)
            a=self.changed
            if a[b,r]-a[t,r]-a[b,l]+a[t,l]==0:
                self.results[key]=self.previous[key]
                return self.results[key]
        self.results[key]=fn(pixels,box)
        return self.results[key]


def refine_shapes(image, mapping, labels, gray=None, residual=None, cache=None, rows=None):
    if cache is not None:
        cache.begin(image)
    def local(fn,pixels,box,margin):
        return fn(pixels,box) if cache is None else cache.check(fn,pixels,box,margin)
    ratio,dx,dy,width,height=mapping
    def bounds(label):
        return tuple(round(label[k]*ratio+offset) for k,offset in zip(('x1','y1','x2','y2'),(dx,dy,dx,dy)))
    solids=[(label,bounds(label)) for label in labels if label['type']=='box' and label['mode']=='solid']
    if gray is None:
        gray=cv2.cvtColor(image,cv2.COLOR_RGB2GRAY)
    removed=set()
    additions=[]
    def native_box(bounds):
        x,y,r,b=bounds
        return dict(x1=max(0,round((x-dx)/ratio)),y1=max(0,round((y-dy)/ratio)),
                    x2=min(width,round((r-dx)/ratio)),y2=min(height,round((b-dy)/ratio)))
    for label,box in solids:
        outline=local(panel_outline,image,box,2)
        if outline:
            if local(decorative,gray,box,58):removed.add(label['id'])
            else:label['outline']=outline
        else:
            split=local(split_overlap,image,box,2)
            if split and not local(decorative,gray,box,58):
                back,outline,front=split
                for part,polygon in [(back,outline),(front,None)]:
                    # An independently detected foreground keeps its assigned material.
                    already=next((s for s in labels if s is not label and s['type']=='box' and
                                  max(abs(i-j) for i,j in zip(bounds(s),part))<=4),None)
                    if already is not None:
                        if polygon and already.get('mode')=='solid':already['outline']=polygon
                        continue
                    child={**label,**native_box(part),'id':str(uuid4()),'sourceBounds':native_box(box)}
                    if polygon:child['outline']=polygon
                    if 'appearance' in child:
                        l,t,r,b=part
                        child['appearance']=cv2.resize(image[t:b,l:r],(12,4),interpolation=cv2.INTER_AREA).tobytes().hex()
                    additions.append(child)
                removed.add(label['id'])
            elif local(preview_box,gray,box,58):
                removed.add(label['id'])
    # A learned proposal can cover the visible arm or title bar without
    # spanning the entire rear surface. Resolve it using supported UI chrome.
    active = [(label, box) for label, box in solids if label['id'] not in removed]
    accepted = [box for _, box in active]
    for rear, outline, front, support in recover_panels(image, accepted):
        if any('outline' in label and near_bounds(bounds(label), rear)
               for label in [*(label for label, _ in active), *additions]):
            continue
        source, source_box = active[support]
        for part, polygon in ((rear, outline), (front, None)):
            if part is None:
                continue
            existing = next((label for label in [*labels, *additions]
                             if label['type'] == 'box' and label['id'] not in removed
                             and near_bounds(bounds(label), part)), None)
            if existing is not None:
                if polygon and existing['mode'] == 'solid':
                    existing.update(native_box(part), outline=polygon)
            else:
                child = {**source, **native_box(part), 'id': str(uuid4()),
                         'sourceBounds': native_box(source_box)}
                if polygon:
                    child['outline'] = polygon
                else:
                    child.pop('outline', None)
                if 'appearance' in child:
                    l,t,r,b = part
                    child['appearance'] = cv2.resize(image[t:b,l:r], (12,4),
                                                     interpolation=cv2.INTER_AREA).tobytes().hex()
                additions.append(child)
    if rows is None:
        rows=text_rows(gray, residual)
    groups=[]
    for row in rows:
        x,y,r,b,sign,bg=row
        for group in reversed(groups):
            l,t,rr,bb,polarity,background=group[-1]
            gap = y-bb
            if (0 <= gap <= max(13,b-y) and abs(x-l) <= max(5,(b-y)*.5)
                    and .50 < (b-y)/(bb-t) < 1.90 and sign == polarity and abs(bg-background) < 14):
                group.append(row)
                break
        else:
            groups.append([row])
    for group in groups:
        l=min(row[0] for row in group);r=max(row[2] for row in group)
        top,bottom=group[0][1],group[-1][3]
        group_bounds=(l,top,r,bottom)
        def same(box,ref):
            return max(abs(a-b) for a,b in zip(box,ref))<=5
        evidence=[label for label,box in solids if same(box,group_bounds) or any(same(box,row[:4]) for row in group)]
        if not evidence:
            continue
        if len(group) == 1 and (r-l < 42 or bottom-top > 17):
            continue
        if local(decorative,gray,group_bounds,58):
            continue
        score=max(label['confidence'] for label in evidence)
        emitted={}
        for row in group:
            if local(decorative,gray,row[:4],58):
                continue
            x,y,end,_=row[:4]
            floor=native_box((x,y,end,y))
            a,t,c=floor["x1"],floor["y1"],floor["x2"]
            if a >= c:
                continue
            if any(other["type"]=="floor" and abs(t-other["y1"])<=max(5,round(5/ratio))
                   and min(c,other["x2"])-max(a,other["x1"])>=.85*max(c-a,other["x2"]-other["x1"])
                   for other in additions):
                continue
            additions.append(dict(type="floor", x1=a, x2=c, y1=t, y2=t, id=str(uuid4()),
                                  confidence=score, sourceBounds=native_box(group_bounds)))
            emitted[row[:4]]=additions[-1]
            for label,box in solids:
                if same(box,row[:4]):
                    removed.add(label["id"])
        # Merged text proposals and individual words can survive NMS alongside
        # a floor. Do not let those fragments block the passage from below.
        if len(group)>=2 and emitted:
            for label,box in solids:
                if label["id"] in removed or "outline" in label:
                    continue
                if len(emitted)==len(group) and same(box,group_bounds):
                    removed.add(label["id"])
                    continue
                match=row_fragments(box,group)
                if match and all(group[i][:4] in emitted for i in match):
                    removed.add(label["id"])
                    for i in match:
                        floor=emitted[group[i][:4]]
                        floor["confidence"]=max(floor["confidence"],label["confidence"])
    return [label for label in labels if label['id'] not in removed]+additions
