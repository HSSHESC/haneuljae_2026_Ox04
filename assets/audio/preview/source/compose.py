"""Frost Formula / original synth score & sound design. Python, NumPy, SciPy, imageio-ffmpeg."""
import json, subprocess, math, functools
from pathlib import Path
import numpy as np
from scipy import signal
import imageio_ffmpeg

ROOT=Path(__file__).resolve().parent.parent
SR=44100
rng=np.random.default_rng(1225)
pi=np.pi
tau=pi*2
sin=np.sin
exp=np.exp
def time(d):
    return np.arange(round(SR*d))/SR
def noise(t,lo,hi):
    x=signal.sosfilt(signal.butter(2,[lo,hi],fs=SR,btype='bandpass',output='sos'),rng.standard_normal(len(t)))
    return x/(x.std()+1e-8)*.35
def env(t,a=.005,r=.04):
    return np.minimum(1,t/a)*np.minimum(1,(t[-1]-t)/r)
def fm(f):
    return np.cumsum(f)*tau/SR
def hz(n):
    return 440*2**((n-69)/12)
def osc(t,f):
    return sin(t*tau*f)
def sweep(t,a,b,rate):
    return fm(b+(a-b)*exp(-t*rate))
def layer(out,x,sec,gain,pan=0,wrap=False):
    i=round(sec*SR)
    if wrap:i%=len(out)
    n=min(len(x),len(out)-i)
    g=np.sqrt([1-pan,1+pan])*gain
    out[i:i+n]+=x[:n,None]*g
    if wrap and n<len(x):out[:len(x)-n]+=x[n:,None]*g
def bus(d):
    return np.zeros((round(d*SR),2),dtype=np.float32)
def space(x,wet=.12):
    y=x.copy()
    for i,dt in enumerate([.043,.069,.112,.173,.241,.326,.409]):
        y+=np.roll(x[:,::(-1 if i%2 else 1)],int(dt*SR),axis=0)*wet*(1-i*.12)
    return y
tracks=[]
def save(group,key,title,x,loop=False,db=-18,desc=''):
    if x.ndim==1:x=np.column_stack((x,x))
    x=x.astype('f')
    x-=x.mean(axis=0)
    rms=np.sqrt(np.mean(x*x))
    x*=min(10**(db/20)/rms,1.65/np.max(np.abs(x)))
    x=np.tanh(x)*.87
    path=ROOT/group/(key+'.ogg')
    path.parent.mkdir(exist_ok=True)
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-loglevel','error','-y','-f','f32le','-ar',str(SR),'-ac','2','-i','-','-c:a','libvorbis','-q:a','5',str(path)],input=x.tobytes(),check=True)
    tracks.append(dict(file=path.relative_to(ROOT).as_posix(),name=title,loop=loop,d=round(len(x)/SR,2),note=desc))
    print(key,round(len(x)/SR,2),flush=True)

@functools.lru_cache(384)
def voice(kind,n,d):
    f=hz(n)
    t=time(d)
    p=t*tau*f
    if kind=='bell':
        a=(sin(p)+.34*sin(p*2.005)+.2*sin(3.97*p)*exp(-7*t)+.13*sin(p*5.4)*exp(-16*t))*exp(-4*t)
    elif kind=='keys':
        a=(sin(p+(.4+1.8*exp(-15*t))*sin(p*2.003))+.27*sin(p*1.001)+.15*sin(2*p))*exp(-3*t)
    elif kind=='bass':
        a=(sin(p+.38*sin(p))+.35*sin(2*p)+.23*sin(3*p)*exp(-9*t))*exp(-1.25*t)
    elif kind=='pad':
        a=(sin(p)+sin(p*.995)+sin(p*1.005)+.25*sin(p*2.006))*.36
    elif kind=='lead':
        q=p+.10*sin(t*34)*np.minimum(t*4,1)-.45*exp(-t*65)
        a=(sin(q)+.52*sin(2*q)+.17*sin(3*q)+.16*sin(4*q)+.29*sin(q*1.005))*(.69+.31*exp(-6*t))
    elif kind=='horn':
        q=p-.7*exp(-t*36)
        a=(sin(q)+.65*sin(q*2)+.31*sin(3*q)+.13*sin(4*q))*(.8+.2*exp(-6*t))
    elif kind=='pluck':
        a=(sin(p)+.45*sin(2*p)+.22*sin(p*3))*exp(-10*t)
    elif kind=='kick':
        a=sin(sweep(t,176,49,40))*exp(-10*t)+.37*noise(t,2200,8000)*exp(-180*t)
    elif kind=='snare':
        a=.6*sin(sweep(t,260,174,55))*exp(-25*t)+1.32*noise(t,950,9600)*exp(-15*t)
    elif kind=='hat':
        a=noise(t,6200,14800)*exp(-5*t/d)
    elif kind=='sleigh':
        a=(sum(osc(t,b) for b in [2160,2870,3760,4580,5920,6750])*.13+noise(t,4800,13000))*(exp(-22*t)+.65*exp(-35*abs(t-.036)))
    elif kind=='crash':
        a=noise(t,3300,14000)*exp(-3*t)
    return (a*env(t,{'pad':.085,'kick':.0008,'snare':.001,'horn':.022,'lead':.012}.get(kind,.004),min(.07,d*.26))).astype('f')

# Root bass and voiced chord tones (C major / A minor).
C=(36,[60,64,67,71]); A=(33,[57,60,64,67]); F=(41,[57,60,64,65])
G=(43,[55,59,62,65]); D=(38,[57,60,62,65]); E=(40,[56,59,62,64])
B=(35,[55,59,62,67]); M=(40,[55,59,62,64])
# Melody events: start beat, MIDI pitch, duration in beats.
hook=[
[(0,76,.7),(.75,79,.24),(1,81,.65),(1.75,79,.25),(2,76,.5),(2.5,72,.4),(3,74,.8)],
[(0,71,.5),(.5,74,.5),(1,79,1.2),(2.5,76,.48),(3,74,.45),(3.5,71,.45)],
[(0,72,.7),(.75,76,.25),(1,81,.7),(2,84,.7),(2.75,83,.25),(3,81,.8)],
[(0,79,1.38),(1.5,76,.4),(2,74,.5),(2.5,72,.45),(3,71,.45),(3.5,67,.42)],
[(0,69,.45),(.5,72,.45),(1,77,.68),(1.75,76,.24),(2,77,.45),(2.5,81,.48),(3,79,.8)],
[(0,76,.73),(.75,74,.25),(1,72,.75),(2,67,.72),(3,71,.47),(3.5,72,.47)],
[(0,74,.94),(1,77,.47),(1.5,76,.43),(2,74,.94),(3,69,.5),(3.5,72,.47)],
[(0,71,.45),(.5,74,.42),(1,79,.95),(2.5,77,.45),(3,76,.43),(3.5,74,.44)]]
bridge=[
[(0,69,1.4),(1.5,72,.43),(2,76,.8),(3,81,.84)],
[(0,79,.95),(1,76,1.3),(2.5,74,.45),(3,72,.92)],
[(0,72,.7),(1,69,.86),(2,65,.5),(2.5,69,.46),(3,72,.88)],
[(0,71,.9),(1,67,.9),(2,74,1.45)],
[(0,76,.5),(.5,77,.47),(1,81,1.45),(3,79,.46),(3.5,77,.48)],
[(0,76,1.9),(2,72,.9),(3,69,.95)],
[(0,74,.48),(.5,77,.45),(1,81,.95),(2,84,.75),(3,81,.88)],
[(0,80,.7),(.75,76,.24),(1,71,.92),(2,68,.6),(3,71,.46),(3.5,74,.46)]]
swing=[
[(0,67,.56),(.66,69,.3),(1,72,.55),(1.66,76,1.2),(3,74,.56),(3.66,72,.26)],
[(0,71,1.22),(1.66,67,.3),(2,62,.5),(2.66,65,.25),(3,67,.65)],
[(0,69,.54),(.66,72,.25),(1,76,1.4),(2.66,79,.24),(3,76,.83)],
[(0,74,.54),(.66,72,.3),(1,71,.56),(1.66,67,1.9)],
[(0,65,.56),(.66,67,.3),(1,69,.5),(1.66,72,1.1),(3,76,.83)],
[(0,79,.45),(.66,76,.3),(1,72,.86),(2,67,.55),(2.66,64,1.1)],
[(0,65,.85),(1,69,.6),(1.66,74,1.3),(3,72,.6)],
[(0,71,.54),(.66,69,.26),(1,67,1.23),(2.66,62,.29),(3,65,.61)]]
def score(key,title,bpm,form):
    beat=60/bpm
    race=key in ('race','final')
    out=bus(len(form)*4*beat)
    for bar,(section,j) in enumerate(form):
        def add(k,b,n,d,g,pan=0):
            layer(out,voice(k,n,round(d*beat,5)),beat*(bar*4+b),g,pan,True)
        def kit(k,b,g,d=.5,pan=0):
            add(k,b,60,d,g,pan)
        alt=section in 'BC'
        root,ch=([A,M,F,G,F,A,D,E] if alt else [C,B,A,M,F,C,D,G])[j]
        quiet=section in 'IC'
        big=section in 'HS'
        # drums and syncopated low register
        if race:
            if j==0:kit('crash',0,.31,3)
            for i in range(4):
                if not quiet or i%2==0:kit('kick',i,.82,.92)
                if i%2 and section!='I':kit('snare',i,.52,.72)
                if not quiet:
                    kit('hat',i+.5,.32,.55,.25)
                    if big:kit('hat',i+.75,.17,.24,-.25)
                if i%2==0:kit('sleigh',i+.48,.17,.58,-.4)
                if not quiet:
                    add('bass',i+.04,root,.39,.29)
                    add('bass',i+.5,root+(12 if i in [1,3] else 0),.42,.43)
                else:add('bass',i,root, .84,.32)
            if j in (3,7):
                for k in range(3 if j==7 else 2):kit('snare',3.25+k*.25,.2+k*.065,.45)
            for i,n in enumerate(ch):
                add('pad',0,n-12,4,.095,(-1)**i*.55)
                if not quiet:
                    for b in [.5,1.5,2.5,3.5]:add('horn',b,n,.33,.092,(-1)**i*.46)
            if section in 'IHB' or key=='final':
                for i in range(16):
                    add('pluck',i*.25,ch[[0,2,1,3,2,1,3,1][i%8]]+12,.23,.102,(-1)**i*.5)
        else:
            for i in range(4):
                kit('hat',i,.19,.48,-.32)
                kit('sleigh',i+.66,.15,.58,.42)
                kit('snare' if i%2 else 'kick',i,.23 if i%2 else .45,.65)
                add('bass',i,root+[0,7,12,7][i],.84,.39)
            for b,d in [(0,.56),(1.66,.65),(2.66,.28),(3,.54)]:
                for i,n in enumerate(ch):add('keys',b,n,d,.16,(-1)**i*.42)
        if section=='I':continue
        # 첫 테마는 낮은 음역의 긴 브라스 리프로 전개하고 16.5초부터 원래 선율로 연결한다.
        if key=='race' and section=='A' and j<7:
            for b,n,d in [(0,ch[2],1.34),(1.5,ch[1],.36),(2,ch[0],1.35),(3.5,ch[1],.42)]:
                add('horn',b,n,d,.31,-.11)
                add('lead',b,n-12,d,.18,.12)
            continue
        phrase=(bridge if alt else hook if race or key=='podium' else swing)[j]
        for b,n,d in phrase:
            k='horn' if key=='podium' or section=='B' else 'lead' if race and not quiet else 'keys' if section=='J' else 'bell'
            add(k,b,n,d if k!='bell' else d+1,.30 if k!='bell' else .26,.06)
            if big or key=='podium':add('horn',b,n-12,d,.13,-.24)
            if b in (0,2) and k!='bell':add('bell',b,n+12,1.6,.10,.27)
        if key=='podium' and bar==0:kit('crash',0,.44,3.4)
    save('music',key,title,space(out),True,-17,str(bpm)+' BPM')
def bars(seq):return [(k,j) for k,n in seq for j in range(n)]
score('lobby','첫눈의 그리드',120,bars([('J',8),('S',8),('B',4)]))
score('race','폴라 스프린트',160,bars([('I',4),('A',8),('B',8),('H',8),('C',8),('B',8),('A',8),('H',8)]))
score('final','라스트 랩',176,bars([('H',8),('B',8),('H',8),('H',8)]))
score('podium','금빛 시상대',144,bars([('S',8),('J',4)]))

def cycle(x):
    # Equal-power crossfade for seamless mechanical and wind loops.
    n=round(.16*SR)
    k=np.linspace(0,pi/2,n)
    y=x[:-n].copy()
    y[:n]=x[-n:]*np.cos(k)+x[:n]*sin(k)
    return y
def motor(t,f):
    p=fm(f*(1+.012*osc(t,6)+.018*osc(t,1.4)+.007*osc(t,17)))
    body=sum(g*sin(p*m+.12*sin(p*.5)) for m,g in [(1,.6),(2,.35),(3,.28),(4,.27),(6,.15),(8,.09),(11,.07)])
    return body*(.88+.12*sin(.5*p))+.24*noise(t,70,520)+.065*noise(t,700,3400)
def chimes(notes,step,d,kind='bell',length=.6):
    y=bus(d)
    for i,n in enumerate(notes):
        layer(y,voice(kind,n,length),step*i,.67+.07*(i%3),(-1)**i*.18)
    return space(y,.055)
def single(group,key,title,x,loop=False,db=-18,desc=''):
    if not loop:
        e=env(time(len(x)/SR),.003,.036)
        x=x*(e if x.ndim==1 else e[:,None])
    save(group,key,title,x,loop,db,desc)
def drive(*a):single('drive',*a)
def item(*a):single('items',*a)
def cue(*a):single('events',*a)
t=time(3.16)
drive('engine','엔진 · 순항',cycle(motor(t,73)),True,-21,'속도에 따라 음높이 조절')
drive('wind','고속 주행 바람',cycle(noise(t,160,1900)*(.85+.15*osc(t,1.2))+.21*noise(t,3200,8100)),True,-26)
drive('skid','코너 마찰',cycle(.55*noise(t,900,4900)+.24*sin(fm(1110+80*osc(t,4)+17*osc(t,31)))+.17*osc(t,1630)),True,-25)
drive('jet','부스터 분사',cycle(.9*noise(t,90,520)+.48*noise(t,480,3600)+.13*osc(t,139)+.08*osc(t,570)),True,-23)
t=time(2.4)
drive('rev','출발 전 공회전',motor(t,46+58*np.sin(pi*t/1.2)**4),False,-21)
t=time(1.1)
drive('boost','부스트 점화',sin(sweep(t,185,42,14))*exp(-5*t)+.25*sin(sweep(t,195,1050,5))*exp(-4*t)+1.8*noise(t,140,4200)*(1-exp(-50*t))*exp(-4*t),False,-16,'잔광 시작에 맞춘 점화음')
for i,n in enumerate([67,71,74]):
    drive('charge'+str(i+1),'코너 차지 '+str(i+1)+'단계',chimes([n,n+7],.053,.4,'pluck',.28),False,-20)
t=time(.64)
drive('wall','벽 충돌',noise(t,110,1900)*exp(-11*t)+.6*sin(sweep(t,120,44,27))*exp(-14*t)+.3*noise(t,1200,4800)*exp(-10*abs(t-.106)))
# 짧은 저역 타격과 차체가 울리는 소리. 금속성 고역 잔향은 제외한다.
impact=sin(sweep(t,145,58,37))*exp(-13*t)+.53*osc(t,112)*exp(-15*t)
drive('bump','카트 충돌',impact+.88*noise(t,75,630)*exp(-23*t),False,-16)
item('pickup','선물상자 획득',chimes([79,83,86,91],.055,.86))
t=time(.68)
item('mushroom','버섯 터보',.55*sin(sweep(t,145,885,4))*exp(-4*t)+noise(t,500,4800)*exp(-6*t)+.3*osc(t,73)*exp(-6*t))
item('shell','등껍질 발사',sin(sweep(t,975,108,9))*exp(-6*t)+noise(t,140,2500)*exp(-7*t))
t=time(1.36)
item('spin','등껍질 회전',cycle((noise(t,600,2600)+.4*sin(fm(245+32*osc(t,10))))*(.55+.4*osc(t,10))),True,-25)
t=time(.32)
item('banana','바나나 설치',sin(sweep(t,660,134,26))*exp(-18*t)+.3*noise(t,300,1600)*exp(-33*t))
t=time(.82)
item('slip','미끄러짐',sin(fm(920+95*osc(t,8)-920*t))*.55*env(t,.023,.42)+.35*noise(t,2000,4900)*exp(-5*t))
item('star','스타 무적',chimes([72,79,84],.06,.62,'bell',.47),False,-18)
t=time(.58)
item('balloon','물풍선 발사',sin(sweep(t,130,770,5))*exp(-6*t)+.51*noise(t,700,4300)*exp(-9*t))
t=time(1.04)
water=bus(1.04)
for i in range(65):
    u=time(rng.uniform(.045,.14))
    f=rng.uniform(340,2400)
    layer(water,sin(fm(f*(1+u*4)))*env(u,.007,.05),rng.exponential(.175)% .83,.19,rng.uniform(-.95,.95))
splash=noise(t,200,6100)*exp(-5*t)+.5*noise(t,80,550)*exp(-9*t)
item('splash','물풍선 착탄',water+splash[:,None])
# 개별 신호와 전체 카운트다운이 같은 음색과 상대 레벨을 사용한다.
# 준비 신호와 GO는 같은 사각파 부저를 쓴다. 준비음은 한 옥타브 낮게 짧게 끊는다.
def buzzer(note,duration,kick,release):
    t=time(duration)
    phase=tau*hz(note)*t
    pulse=sin(phase)+.29*sin(3*phase)+.12*sin(5*phase)+.05*sin(7*phase)
    body=.56*sin(.5*phase)+.16*sin(1.5*phase)
    strike=kick*sin(sweep(t,192,75,31))*exp(-19*t)
    return np.tanh(1.52*(pulse+body+strike))*env(t,.002,release)
count=buzzer(72,.32,.57,.043)
go=buzzer(84,.69,.78,.065)
cue('count','출발 신호',count,False,-8)
cue('go','출발!',go,False,-5)
grid=bus(4.0)
for i in range(3):layer(grid,count,i,.41)
layer(grid,go,3,.67)
cue('grid','출발 카운트다운 전체',grid,False,-10)
# 빠른 음정 상승 없이 고정된 음높이에서 부드럽게 켜지는 단발 신호.
t=time(.44)
lap=(osc(t,880)+.19*osc(t,1760)*exp(-7*t)+.085*osc(t,2640)*exp(-13*t))
lap*=env(t,.016,.11)*exp(-5.7*t)
cue('lap','랩 통과',lap,False,-15)
# 첫 타에 기존 랩 통과음을 겹치고, 똑같은 두 음의 경고를 간격을 두고 반복한다.
alert=bus(1.27)
layer(alert,lap,0,.46)
for at in [0,.415,.830]:
    for delay,d,f in [(0,.092,880),(.094,.235,1318.51)]:
        u=time(d)
        bell=(osc(u,f)+.29*osc(u,2*f)*exp(-9*u)+.11*osc(u,3*f)*exp(-17*u))
        layer(alert,bell*env(u,.003,.048)*exp(-u*3.5),at+delay,.82)
cue('last','마지막 랩 알림',alert,False,-15)
t=time(.2)
tick=noise(t,1800,7000)*exp(-46*t)+osc(t,1480)*exp(-29*t)
cue('tick','종료 10초 전 · 초침 1회',tick,False,-22)
# 긴 소리가 한꺼번에 처지지 않도록 짧은 응원 구호와 박수를 여러 방향에서 섞는다.
def cheering():
    people=np.random.default_rng(325)
    rand=people.uniform
    crowd=bus(2.75)
    for i in range(126):
        low,high,short,long=people.choice([(115,230,.16,.52),(190,350,.24,.74),
                                           (280,465,.38,1.17),(400,625,.16,.57),
                                           (250,430,.8,1.72)])
        duration=rand(short,long)
        t=time(duration)
        x=t/duration
        start=rand(.01,min(2.62-duration,2.1))*(.36 if i<60 else 1)
        # 짧은 '헤이', 높게 솟는 '우', 넓은 '와' 세 가지 음역 변화
        shape=i%3
        rise=1-exp(-x*8)
        if shape==0:
            curve=1+.14*rise-.07*x
            f1,f2=620-250*x,1700+480*x
        elif shape==1:
            curve=1+.37*sin(pi*.84*x)
            f1,f2=450+120*rise,940+180*rise
        else:
            curve=1+.19*rise+.08*x
            f1,f2=560+310*rise,1020+270*rise
        f=rand(low,high)*(curve+.017*osc(t,rand(4,9)))
        phase=fm(f)
        vowel=np.zeros_like(t)
        for h in range(1,11):
            freq=h*f
            gains=(.2/h+.8*exp(-((freq-f1)/210)**2)+.55*exp(-((freq-f2)/260)**2)
                   +.23*exp(-((freq-2900)/460)**2))
            vowel+=gains*sin(h*phase+rand(0,tau))
        layer(crowd,vowel*env(t,rand(.018,.074),duration*.29),start,rand(.023,.07),rand(-1,1))
    for i in range(28):
        at=rand(.03,.84)
        gap=rand(.21,.43)
        pan=rand(-1,1)
        while at<2.63:
            u=time(.075)
            clap=noise(u,rand(650,1250),rand(3500,7100))*exp(-55*u)*env(u,.001,.015)
            layer(crowd,clap,at,rand(.39,.94),pan)
            at+=gap+rand(-.03,.03)
    for at,pitch,pan in [(.39,1590,-.66),(1.32,1820,.7),(1.76,1510,.32)]:
        u=time(.4)
        layer(crowd,sin(fm(pitch+420*sin(7*u)+23*osc(u,19)))*env(u,.045,.11),at,.053,pan)
    return space(crowd,.08)*env(time(2.75),.08,.72)[:,None]
crowd=cheering()
cue('cheer','관중 함성 · 합성',crowd,False,-21)

def trumpet(n,d):
    t=time(d)
    p=fm(hz(n)*(1-.029*exp(-85*t)+.004*osc(t,5.6)*np.minimum(1,t*3)))
    brass=sum(sin(p*h)*g*(1-exp(-t*180/h)) for h,g in enumerate(
        [1,.94,.76,.62,.47,.33,.26,.18,.12,.07],1) if g)
    return brass*env(t,.009,min(.19,d*.32))*(.78+.22*exp(-12*t))
finish=bus(1.66)
for at,d,chord in [(0,.185,[55,62,67]),(.255,1.01,[60,64,67,72])]:
    for i,n in enumerate(chord):
        layer(finish,trumpet(n,d),at+.003*i,.23,(-1)**i*.24)
    layer(finish,voice('kick',60,.41),at,.78)
cue('finish','결승선 팡파르',space(finish,.082),False,-16)
cue('menu','메뉴 이동 · 결정',chimes([76,79],.045,.24,'pluck',.15),False,-21)
(ROOT/'tracks.js').write_text('const tracks = '+json.dumps(tracks,ensure_ascii=False,indent=2)+';\n',encoding='utf8')

