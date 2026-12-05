"""Build a deterministic private suite from the canonical runtime map."""
import gzip,hashlib,io,json,re,sys,tarfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
dest=Path(sys.argv[1]).resolve()
if dest.exists():raise ValueError('Choose a new output path')
def read(rel):
 p=root/rel
 if p.is_symlink() or not p.resolve().is_relative_to(root) or not p.is_file():raise ValueError(rel)
 return p.read_bytes()
skill_base='packages/scean/runtime-skills/'
skill_manifest='\n'.join(read(f'packages/scean/core/{name}.mjs').decode('utf-8') for name in ('writing-mode','writer-workflow'))
skill_hashes={}
for sha,rel in re.findall(r'''["']?sha256["']?:\s*["']([a-f0-9]{64})["'],\s*["']?relative["']?:\s*["']\.\./runtime-skills/([^"']+)["']''',skill_manifest):
 if rel in skill_hashes and skill_hashes[rel]!=sha:raise ValueError('Conflicting skill hash: '+rel)
 skill_hashes[rel]=sha
def canon(b,name):
 if name.startswith(skill_base):
  rel=name.removeprefix(skill_base)
  if rel not in skill_hashes:raise ValueError('Unpinned runtime skill: '+rel)
  lf=b.replace(b'\r\n',b'\n')
  for candidate in (b,lf,lf.replace(b'\n',b'\r\n')):
   if hashlib.sha256(candidate).hexdigest()==skill_hashes[rel]:return candidate
  raise ValueError('Runtime skill differs from the pinned bytes: '+rel)
 return b if name.endswith(('.png','.tgz','.zip')) else b.replace(b'\r\n',b'\n')
pkg=json.loads(read('package.json'))
spec=json.loads(read('BUILD-MAP.json'))
by={}
for row in spec['runtime']:
 src,dst=row['source'],row['path']
 if dst in by or not dst.startswith('packages/') or '..' in Path(dst).parts:raise ValueError(dst)
 if canon(read(src),dst)!=canon(read(dst),dst):raise ValueError('Rebuild required: '+dst)
 by[dst]=canon(read(dst),dst)
if set(skill_hashes)!={n.removeprefix(skill_base) for n in by if n.startswith(skill_base)}:raise ValueError('Incomplete runtime skill inventory')
by['package.json']=canon(read('package.json'),'package.json')
for n in pkg['files']:
 if n=='packages':continue
 p=root/n
 if p.is_dir():
  for child in sorted(p.rglob('*')):
   if child.is_file():
    rel=child.relative_to(root).as_posix();by[rel]=canon(read(rel),rel)
 else:by[n]=canon(read('docs/PLUGIN-README.zh-TW.md' if n=='README.md' else n),n)
for rel in ['packages/scean/package.json','packages/studio/package.json']:
 if json.loads(by[rel])['version']!=pkg['version']:raise ValueError('Package versions differ')
for rel in by:
 if any(x in rel.split('/') for x in ('.git','.dsh','credentials','evidence','current.json','node_modules')):raise ValueError('Not a package file: '+rel)
data=io.BytesIO()
with gzip.GzipFile(filename='',fileobj=data,mode='wb',mtime=0,compresslevel=9) as gz, tarfile.open(fileobj=gz,mode='w',format=tarfile.PAX_FORMAT) as tar:
 for n,b in sorted(by.items()):
  item=tarfile.TarInfo('package/'+n);item.size=len(b);item.mode=0o644;tar.addfile(item,io.BytesIO(b))
encoded=data.getvalue();dest.parent.mkdir(parents=True,exist_ok=True)
with dest.open('xb') as f:f.write(encoded)
print(json.dumps({'version':pkg['version'],'files':len(by),'sha256':hashlib.sha256(encoded).hexdigest()}))
