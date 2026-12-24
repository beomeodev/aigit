import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const helper=fileURLToPath(new URL('../scripts/pickle-inbox-worker.py',import.meta.url))
const py=spawnSync('python3',['--version'],{encoding:'utf8'})
test('Pickle check uses named Vault env, only peeks, separates no work and failures', {skip:py.status!==0},()=>{
 const source=`
import sys,os,runpy,urllib.request,io,json,contextlib
helper=sys.argv[1]
token="a"*64
os.environ["CROWN_PICKLE_INBOX_URL"]="https://example.invalid:8443"
os.environ["CROWN_PICKLE_INBOX_TOKEN"]=token
mod=runpy.run_path(helper)
calls=[]
class Response(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self,*args): self.close()
class Opener:
    def open(self,req,timeout):
        calls.append(req.full_url)
        assert req.get_header("Authorization")=="Bearer "+token
        assert req.data==b"{}"
        assert timeout==20
        return Response(json.dumps(payload).encode())
urllib.request.build_opener=lambda *a:Opener()
for payload,expected in [({"available":True,"blocked":False},0),({"available":False,"blocked":False},1),({"available":False,"blocked":True},1)]:
    sys.argv=[helper,"check"]
    out=io.StringIO()
    with contextlib.redirect_stdout(out): assert mod["main"]()==expected
    assert out.getvalue()==""
assert calls==["https://example.invalid:8443/peek"]*3
os.environ.pop("CROWN_PICKLE_INBOX_TOKEN")
try: mod["main"]()
except KeyError: pass
else: raise AssertionError("missing Vault secret must fail closed")
assert len(calls)==3
`
 const r=spawnSync('python3',['-c',source,helper],{encoding:'utf8',timeout:5000})
 assert.equal(r.status,0,r.stderr)
 assert.equal(r.stdout,'')
})
