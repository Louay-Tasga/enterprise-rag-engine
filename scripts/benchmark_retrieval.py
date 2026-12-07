#!/usr/bin/env python3
"""Isolated lexical retrieval benchmark over the checked-in synthetic corpus.
No model calls, operational databases, credentials or external network required.
"""
from pathlib import Path
import argparse,hashlib,json,os,platform,statistics,sys,tempfile,time


def run(repeats=20,k=6):
    if repeats<1 or not 1<=k<=12:raise ValueError('repeats >= 1 and 1 <= k <= 12 required')
    root=Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory(prefix='rag-lexical-benchmark-') as tmp:
        os.environ['RAG_DATA_DIR']=tmp
        os.environ['RAG_DATABASE_URL']='sqlite:///'+str(Path(tmp)/'evaluation.db')
        os.environ['RAG_TOP_K']=str(k)
        sys.path.insert(0,str(root/'backend'))
        from rag.db import Base,engine,DB,Workspace,KnowledgeBase,Document,Chunk
        from rag.ingestion import extract,chunk_pages
        from rag.security import Identity
        import rag.retrieval as retrieval
        from rag.config import settings
        def no_embedding(*args,**kwargs):raise AssertionError('Offline benchmark must never call an embedding service')
        retrieval.embed=no_embedding
        Base.metadata.create_all(engine)
        manifest=json.loads((root/'demo/manifest.json').read_text())
        cases=json.loads((root/'demo/evaluation.json').read_text())
        hashes={};chunk_count=0
        with DB() as db:
            db.add(Workspace(id='benchmark',name='Synthetic benchmark',demo=True));db.flush()
            db.add(KnowledgeBase(id='benchmark-kb',workspace_id='benchmark',name='Synthetic corpus'));db.flush()
            for index,item in enumerate(manifest):
                p=root/'demo/documents'/item['file'];data=p.read_bytes();hashes[item['file']]=hashlib.sha256(data).hexdigest();did=f'doc-{index:03}'
                db.add(Document(id=did,workspace_id='benchmark',kb_id='benchmark-kb',title=item['title'],filename=item['file'],category=item['category'],version=item['version'],identifier=item['identifier'],content_hash=hashes[item['file']],size=len(data),status='indexed'));db.flush()
                for page,section,text in chunk_pages(extract(data,'.md')):
                    db.add(Chunk(workspace_id='benchmark',document_id=did,text=text,section=section,page=page,embedding=[1.0],model=settings.embedding_model));chunk_count+=1
            db.commit()
        identity=Identity('benchmark','viewer','benchmark-owner','benchmark-session',True,'unused','synthetic')
        rows=[];latencies=[]
        for case in cases:
            # Warm each query once; timed repetitions include DB access and BM25 scoring.
            retrieval.retrieve(identity,case['question'],mode='keyword')
            for _ in range(repeats):
                start=time.perf_counter();sources=retrieval.retrieve(identity,case['question'],mode='keyword');latencies.append((time.perf_counter()-start)*1000)
            expected=set(case['expected_identifiers']);found=[s['identifier'] for s in sources]
            positions=[i+1 for i,identifier in enumerate(found) if identifier in expected]
            rows.append({'question':case['question'],'expected_identifiers':sorted(expected),'retrieved_identifiers':found,'support_recall':len(expected&set(found))/len(expected),'hit':bool(positions),'reciprocal_rank':1/min(positions) if positions else 0})
        latencies.sort()
        result={'schema':1,'mode':'keyword-only','k':k,'documents':len(manifest),'chunks':chunk_count,'queries':len(cases),'repetitions_per_query':repeats,'timed_requests':len(latencies),'hit_rate':statistics.mean(r['hit'] for r in rows),'mean_support_recall':statistics.mean(r['support_recall'] for r in rows),'mrr':statistics.mean(r['reciprocal_rank'] for r in rows),'warm_latency_ms':{'median':statistics.median(latencies),'p95':latencies[max(0,__import__('math').ceil(.95*len(latencies))-1)]},'corpus_sha256':hashlib.sha256(json.dumps(hashes,sort_keys=True).encode()).hexdigest(),'evaluation_sha256':hashlib.sha256((root/'demo/evaluation.json').read_bytes()).hexdigest(),'environment':{'python':platform.python_version(),'system':platform.system(),'machine':platform.machine()},'cases':rows,'limitations':['Synthetic development queries, not independent held-out evidence.','Lexical BM25 path only; placeholder vectors are never used for ranking.','No LLM inference, semantic quality, tokens/sec or production throughput measured.','Single process and warm local SQLite cache.']}
        engine.dispose()
        return result

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--repeats',type=int,default=20);p.add_argument('--k',type=int,default=6);p.add_argument('--output',type=Path,required=True);a=p.parse_args()
    result=run(a.repeats,a.k);a.output.parent.mkdir(parents=True,exist_ok=True);a.output.write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({key:result[key] for key in ['mode','documents','chunks','queries','hit_rate','mean_support_recall','mrr','warm_latency_ms']},indent=2))
