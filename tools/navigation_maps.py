"""Freeze detector maps before generating navigation tasks. Split by screenshot source."""
from pathlib import Path
import json
from visual_model import Engine

def main():
    out=Path('runs/coin-navigation')
    out.mkdir(parents=True,exist_ok=True)
    engines={p:Engine(Path('runs')/model/'selector.pt') for p,model in [('web','geometry-v7'),('desktop','geometry-v6')]}
    specs=[
        ('train','public-web/train','web',None),('train','vision-train/train','desktop',None),
        ('train','v3/train','desktop',40),('validation','public-web/validation','web',None),
        ('validation','v3/validation','desktop',7),('test','public-final/validation','web',None),
        ('test','vision-holdout/validation','desktop',None)]
    result=[]
    for split,location,profile,limit in specs:
        files=sorted((Path('corpus')/location).glob('*/screenshot.png'))
        if limit: files=files[:limit]
        for path in files:
            map_=engines[profile].geometry(path,.65 if profile=='web' else .86)
            result.append(dict(name=str(path.parent.relative_to('corpus').as_posix()),split=split,profile=profile,
                               width=map_['width'],height=map_['height'],labels=map_['labels']))
    (out/'maps.json').write_text(json.dumps(result),encoding='utf8')
    print('Saved',len(result),'inferred maps.')

if __name__=='__main__': main()
