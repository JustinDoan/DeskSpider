"""Recover visible shapes of overlapping windows with conventional title bars."""
import cv2
import numpy as np


def flat_surfaces(image):
    """Find uniform fill components and retain their rectilinear silhouettes."""
    sample = image[::9, ::9].reshape(-1, 3).astype(np.uint32)
    packed = (sample[:, 0] << 16) | (sample[:, 1] << 8) | sample[:, 2]
    colors, counts = np.unique(packed, return_counts=True)
    for index in np.argsort(counts)[-12:][::-1]:
        if counts[index] < len(sample) * .02:
            break
        packed_color = int(colors[index])
        color = np.array([packed_color >> 16, (packed_color >> 8) & 255, packed_color & 255])
        low = np.maximum(0, color - 3).astype(np.uint8)
        high = np.minimum(255, color + 3).astype(np.uint8)
        # Reject colors whose coarse components cannot span a window. The
        # final rectangle and cutout still use the original reference pixels.
        coarse = cv2.inRange(image[::3, ::3], low, high)
        coarse = cv2.morphologyEx(coarse, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
        coarse_contours, _ = cv2.findContours(coarse, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        plausible = False
        for contour in coarse_contours:
            x, y, w, h = cv2.boundingRect(contour)
            if w < 22 or h < 17 or min(x, y) == 0:
                continue
            if x+w >= coarse.shape[1] or y+h >= coarse.shape[0]:
                continue
            plausible = True
            break
        if not plausible:
            continue
        mask = cv2.inRange(image, low, high)
        bridged = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
        contours, _ = cv2.findContours(bridged, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            x, y, w, h = cv2.boundingRect(contour)
            if w < 70 or h < 55 or min(x, y) < 4 or x+w > image.shape[1]-4 or y+h > image.shape[0]-4:
                continue
            polygon = cv2.approxPolyDP(contour, 2.0, True).reshape(-1, 2)
            if len(polygon) not in (4, 6):
                continue
            steps = np.abs(polygon - np.roll(polygon, 1, axis=0))
            if np.any(steps.min(axis=1) > 2):
                continue
            yield (x, y, x+w, y+h), polygon, mask


def title_bar(mask, box):
    """Confirm that the component has a chrome row and a long horizontal divider."""
    x, y, r, b = box
    w, h = r-x, b-y
    cells = mask[y:y+min(40,h//3), x+4:r-4] > 0
    for row in range(12, len(cells)-3):
        line = cells[row]
        if line.mean() > .55:
            continue
        # A full-width or partially occluded horizontal separator is flanked
        # by fill. Crop to pixels that belong to the surface above and below.
        covered = cells[row-3] & cells[row+3]
        if covered.sum() < w*.24 or line[covered].mean() > .22:
            continue
        # Window controls leave distinct marks in the upper-right area.
        marks = ~cells[2:row-2, int((w-8)*.77):]
        if marks.size and .012 < marks.mean() < .29:
            if (marks.mean(axis=0) > .17).sum() >= 4:
                return True
    return False


def describe_cutout(bounds, polygon, foreground=None):
    x, y, r, b = bounds
    w, h = r-x, b-y
    inner = [p for p in polygon if min(p[0]-x, r-p[0], p[1]-y, b-p[1]) > 5]
    if len(inner) != 1:
        return None
    a, c = map(int, inner[0])
    locations = [(x+4, y+4), (r-5, y+4), (x+4, b-5), (r-5, b-5)]
    absent = [i for i, corner in enumerate(locations) if cv2.pointPolygonTest(polygon, corner, False) < 0]
    if len(absent) != 1:
        return None
    right, bottom = bool(absent[0] & 1), bool(absent[0] & 2)
    fraction_x, fraction_y = (a-x)/w, (c-y)/h
    if not (.19 <= fraction_x <= .81 and .19 <= fraction_y <= .81):
        return None
    if foreground:
        l, t, rr, bb = foreground
        if abs((l if right else rr)-a) > 4 or abs((t if bottom else bb)-c) > 4:
            return None
        if not ((rr >= r-2 if right else l <= x+2) and (bb >= b-2 if bottom else t <= y+2)):
            return None
        a, c = l if right else rr, t if bottom else bb
    u, v = round(1000*(a-x)/w), round(1000*(c-y)/h)
    if not right:
        u = 1000-u
    if not bottom:
        v = 1000-v
    return [[a if right else 1000-a, c if bottom else 1000-c]
            for a,c in [(0,0),(1000,0),(1000,v),(u,v),(u,1000),(0,1000)]]


def near_bounds(first, second):
    return max(abs(a-b) for a, b in zip(first, second)) <= 5


def recover_panels(image, accepted):
    if not accepted:
        return
    surfaces = list(flat_surfaces(image))
    recovered = []
    for rear, polygon, rear_mask in surfaces:
        if len(polygon) != 6:
            continue
        x, y, r, b = rear
        support = next((index for index, box in enumerate(accepted) if near_bounds(box, rear)), None)
        if support is None:
            support = next((index for index, box in enumerate(accepted)
                            if x-5 <= box[0] < box[2] <= r+5 and abs(box[1]-y) <= 5
                            and box[2]-box[0] >= (r-x)*.38 and box[3]-box[1] <= (b-y)*.35), None)
        if support is None or any(near_bounds(rear, prior) for prior in recovered):
            continue
        rear_chrome = title_bar(rear_mask, rear)
        for front, rectangle, front_mask in surfaces:
            if len(rectangle) != 4:
                continue
            outline = describe_cutout(rear, polygon, front)
            if outline and title_bar(front_mask, front):
                recovered.append(rear)
                yield rear, outline, front, support
                break
        else:
            if rear_chrome:
                outline = describe_cutout(rear, polygon)
                if outline:
                    recovered.append(rear)
                    yield rear, outline, None, support
