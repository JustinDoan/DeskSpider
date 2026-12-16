// Compile separately from the shared library to exercise the internal geometry.
#include "mica.c"
#include <assert.h>

int main(void) {
    Lane s={.face=3,.w=800,.h=500,.x=400,.y=493.5f,.shelf=250,.left=300,.right=500};
    assert(bridge(&s,400,120));
    assert(s.count==1 && s.lines[0].dy==-250);
    assert(!bridge(&s,500,0)); // cooling down
    s.cooldown=0;
    assert(!bridge(&s,400,100)); // same endpoints
    assert(!bridge(&s,400,540)); // points outside
    s.fx=410;s.fy=359;
    assert(s.silk&cell(&s,s.fx,s.fy));
    assert(!snag(&s,405,355)); // same coverage cell, no crossing
    s.fx=410;s.fy=140;
    assert(!snag(&s,390,140)); // beyond the shelf
    s.fy=350;
    assert(snag(&s,390,350));
    assert(s.fx==400 && s.fy==350);
    s.lines[s.count++]=(Strand){395,310,0,100};
    s.fx=410;
    assert(snag(&s,390,350));
    assert(s.fx==395); // first crossing in flight order
    s.count=MAX_SILK;
    assert(!bridge(&s,200,0));
    return 0;
}
