"""Sequential local API smoke benchmark. Never starts/stops Ollama or other workloads."""
import argparse
import json
import time
from pathlib import Path
import httpx
p=argparse.ArgumentParser();p.add_argument('--base',default='http://127.0.0.1:8210');p.add_argument('--runs',type=int,default=1);p.add_argument('--origin',default='http://127.0.0.1:3210');args=p.parse_args()
results=[]
with httpx.Client(base_url=args.base,timeout=150) as c:
 r=c.post('/api/auth/demo',headers={'origin':args.origin});r.raise_for_status()
 headers={'origin':args.origin,'x-workspace-mode':'demo','x-csrf-token':r.json()['csrf']}
 for run in range(args.runs):
  started=time.perf_counter();first=None;events=[]
  with c.stream('POST','/api/chat',headers=headers,json={'question':'What is the recommended maintenance interval for the HX-400 hydraulic pump?'}) as response:
   response.raise_for_status();kind=''
   for line in response.iter_lines():
    if line.startswith('event: '):kind=line[7:]
    if line.startswith('data: '):
     payload=json.loads(line[6:]);events.append({'event':kind,'data':payload})
     if kind=='token' and first is None:first=(time.perf_counter()-started)*1000
     print(kind,str(payload)[:180],flush=True)
  results.append({'run':run+1,'first_validated_paragraph_ms':first,'total_ms':(time.perf_counter()-started)*1000,'events':events})
Path(__file__).resolve().parents[1].joinpath('docs/local-benchmark.json').write_text(json.dumps(results,indent=2))
