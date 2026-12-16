"""Optional packaged Windows kernels. Other platforms use the training reference."""
import ctypes
import os
from pathlib import Path
import numpy as np

_library=None
_dll=Path(__file__).with_name("geometry_features.dll")
if os.name=="nt" and _dll.is_file():
    _library=ctypes.CDLL(str(_dll))
    pointer=ctypes.c_void_p
    _library.geometry_counts.argtypes=[pointer,ctypes.c_int,pointer]
    _library.geometry_counts.restype=None
    _library.geometry_relations.argtypes=[pointer,pointer,ctypes.c_int,pointer]
    _library.geometry_relations.restype=None

_select=getattr(_library,"geometry_select",None)
_color=getattr(_library,"geometry_color",None)
if _color is not None:
    _color.argtypes=[pointer,ctypes.c_int,ctypes.c_int,pointer,ctypes.c_int,pointer]
    _color.restype=ctypes.c_int

def color_stats(image,inner,outer):
    if _library is None or _color is None or image.dtype!=np.uint8 or image.shape[2:]!=(3,):
        return None
    rgb=np.ascontiguousarray(image)
    boxes=np.ascontiguousarray(np.concatenate((inner,outer)),dtype=np.int32)
    if boxes.ndim!=2 or boxes.shape[1]!=4:
        raise ValueError("expected rectangles")
    rows=np.empty((len(boxes),12),np.float64)
    if not _color(rgb.ctypes.data,rgb.shape[1],rgb.shape[0],boxes.ctypes.data,len(boxes),rows.ctypes.data):
        return None
    n=len(inner)
    return rows[:n,:3],rows[n:,:3],rows[:n,3:6]

if _select is not None:
    _select.argtypes=[ctypes.c_void_p,ctypes.c_int,ctypes.c_float,ctypes.c_int,ctypes.c_void_p]
    _select.restype=ctypes.c_int

def select(rectangles, threshold, limit):
    if _select is None:
        return None
    rectangles=np.ascontiguousarray(rectangles,dtype=np.int32)
    kept=np.empty(min(limit,len(rectangles)),np.int32)
    count=_select(rectangles.ctypes.data,len(rectangles),threshold,len(kept),kept.ctypes.data)
    return kept[:count]

def counts(boxes):
    if _library is None:
        return None
    boxes=np.ascontiguousarray(boxes,dtype=np.float32)
    result=np.empty((len(boxes),3),np.int32)
    _library.geometry_counts(boxes.ctypes.data,len(boxes),result.ctypes.data)
    return result.T

def relations(boxes,prior):
    if _library is None:
        return None
    coords=np.ascontiguousarray(boxes[:,:4],dtype=np.float32)
    control=np.ascontiguousarray(prior[:,1]+prior[:,2],dtype=np.float32)
    result=np.empty((len(boxes),16),np.float32)
    _library.geometry_relations(coords.ctypes.data,control.ctypes.data,len(boxes),result.ctypes.data)
    return result
