import json, collections, datetime, sys
out=json.load(open('opt_output_D.json',encoding='utf-8'))
st=[d for d in out['duties'] if d['role'] in ('คุมสอบ','จ่ายข้อสอบ','เปิดห้อง')]
byp=collections.defaultdict(set)
for d in st: byp[d['email']].add(d['date'])
def wk(i):
    d=datetime.date.fromisoformat(i)
    return i if d.isoweekday()==6 else ((d-datetime.timedelta(days=1)).isoformat() if d.isoweekday()==7 else None)
pair=set(); split=set(); three=set(); wkn=collections.Counter()
for e,ds in byp.items():
    dd=sorted(datetime.date.fromisoformat(x) for x in ds if datetime.date.fromisoformat(x).isoweekday()>=6)
    wkn[len(dd)]+=1
    if len(dd)>=3: three.add(e)
    if len({wk(x.isoformat()) for x in dd})>1: split.add(e)
    if any((dd[i]-dd[i-1]).days==1 and dd[i-1].isoweekday()==6 for i in range(1,len(dd))): pair.add(e)
v=sorted(out['perPersonLoad'].values()); m=sum(v)/len(v)
sd=(sum((x-m)**2 for x in v)/len(v))**0.5
print(f"  {sys.argv[1]:>5s} │ {len(pair):3d} │ {len(split):3d} │ {len(pair|split):4d} │ {len(three):3d} │ {wkn[0]:3d} │ {v[0]}-{v[-1]}  {sd:.2f}")
