"""Build from user-supplied sources. No generated definitions. Requires pymupdf, bs4, python-docx."""
from pathlib import Path
from collections import Counter
import re, json, hashlib, unicodedata, sys
from urllib.parse import quote
import fitz
from bs4 import BeautifulSoup
from docx import Document
root=Path(sys.argv[1] if len(sys.argv)>1 else '/mnt/data'); out=Path(__file__).resolve().parents[1]/'public'
bank={}; stats={}; corpus=[]
def norm(s): return re.sub(r'\s+',' ',unicodedata.normalize('NFKC',s)).strip()
def add(w,m,source,tags=(),note=''):
 w=norm(w); m=norm(m)
 if not re.fullmatch(r"[A-Za-z][A-Za-z0-9’' .–\-…/]*",w) or not re.search('[\u3400-\u9fff]',m) or len(w)>110 or len(m)>1500: return False
 k=w.lower().replace("’", "' ".strip()).replace("‘", "'").replace("–", "-").replace("—", "-"); a=bank.get(k)
 if not a:
  a=bank[k]={'id':'word:'+quote(k,safe="~!*'()-._"),'word':w,'meaning':m,'tags':[],'sources':[]}
 elif len(a['meaning'])<8 and len(m)>len(a['meaning']): a['meaning']=m
 if source not in a['sources']: a['sources'].append(source); stats[source]=stats.get(source,0)+1
 for t in tags:
  if t not in a['tags']: a['tags'].append(t)
 if note and not a.get('note'): a['note']=norm(note)
 return True
for line in (root/'cet4_6_words.txt').read_text(encoding='utf-8-sig').splitlines():
 x=line.split('\t',1)
 if len(x)==2: add(*x,'上传 TXT（四/六级混合）')
html=next(root.glob('六级真题与中国文化*.html'))
s=BeautifulSoup(html.read_text(),'html.parser'); tag=''
for tr in s.select('tr'):
 if 'group' in tr.get('class',[]): tag='资料高频' if '高频' in tr.get_text() else '资料低频'; continue
 cells=[td.get_text(' ',strip=True) for td in tr.select('td')]
 if len(cells)>=2: add(cells[0],cells[1],'真题与中国文化背诵清单',[tag],cells[2] if len(cells)>2 else '')
# New Oriental: only headword+IPA definition blocks; skip example/etymology prose; no guessed meaning.
f=next(root.glob('新东方*.pdf')); d=fitz.open(f)
for page in d:
 lines=page.get_text().splitlines(); i=0
 while i<len(lines):
  line=lines[i]; match=re.match(r"^([A-Za-z][A-Za-z' -]{0,50})\s*\[([^\]]{1,65})\]\s*(.*)$",line)
  if not match: i+=1; continue
  w,ipa,m=match.groups(); i+=1; continuation=[]
  while i<len(lines) and not lines[i].startswith('【') and not re.match(r'^[A-Za-z][A-Za-z\' -]{0,50}\s*\[',lines[i]) and len(continuation)<4:
   if not re.search(r'[\u3400-\u9fff]',lines[i]) and not re.fullmatch(r'\s*(?:adj|adv|n|v|vt|vi|prep|conj|pron|int)\.\s*',lines[i]): break
   continuation.append(lines[i]); i+=1
  gloss=m+(' '+ ' '.join(continuation) if continuation else ''); gloss=re.split(r'词源|【|词根记忆|联想记忆',gloss)[0].strip()
  if re.match(r'\s*(?:\[\w+\.\]\s*)?(?:adj|adv|n|v|vt|vi|prep|conj|pron|int|num|art|abbr)\.',gloss) and len(gloss)<500:
   add(w,gloss,'新东方六级词汇（可提取词条）',['新东方'])
d.close()
# Actual writing collocations, numbered entries only
f=root/'CET6六级写作与翻译_全册校订版.pdf'; d=fitz.open(f)
for page in d:
 t=unicodedata.normalize('NFKC',page.get_text());
 if '主题搭配' not in t: continue
 for match in re.finditer(r'(?m)^\s*\d{3}\s+([A-Za-z][^\n]+)\n([^\n]+)',t):
  add(match[1],match[2],'六级写作与翻译·全册校订版',['写译搭配'])
d.close()
# Chinese cultural terms section; only unambiguous numbered single-line bilingual pairs.
doc=Document(root/'《中国文化》英语教程复习题及答案.docx'); content='\n'.join(p.text for p in doc.paragraphs)
content=re.split(r'(?im)^\s*II\s*[.、．]',content)[0]
for match in re.finditer(r'(?m)(?:^|\s)(\d{1,3})\s*[.．、]\s*([^\n]*?[\u3400-\u9fff][^\n]*?)\s+([A-Za-z][^\n]*?)(?=\s+\d{1,3}\s*[.．、]|\n|$)',content):
 cn,en=norm(match[2]),norm(match[3]);
 if len(cn)>45 or re.search(r'[\u3400-\u9fff]',en) or en in ['The Book ofSongs','Suhou Embroidery','boccaro teapot']: continue
 # avoid truncated multiline entries: select complete source lines only, preserve alternate terms separately
 for w in re.split(r'\s*/\s*',en):
  if not re.search(r'\d',w): add(w,cn,'中国文化教程复习题及答案（术语节）',['中国文化'])
# User's original 27-list DOCX avoids broken Chinese glyphs in its PDF.
shape=root/'六级形近词三册整合_70词均衡背诵List.docx'
if shape.exists():
 d=Document(shape); list_index=0
 for t in d.tables:
  if len(t.columns)!=5 or not any('核心释义' in c.text for c in t.rows[0].cells): continue
  list_index+=1; group=[]; groups=[]
  for r in t.rows[1:]:
   cells=[norm(c.text) for c in r.cells]
   if cells[0].isdigit():
    _,w,pos,meaning,note=cells
    if add(w,pos+' '+meaning,'六级形近词三册整合',['形近词册',f'List {list_index:02d}'],note): group.append(w.lower())
   elif len(set(cells))==1 and cells[0]:
    if group: groups.append(group)
    group=[]
  if group: groups.append(group)
  for g in groups:
   if list_index>=21 and 2<=len(g)<=20:
    for k in g:
     if k in bank: bank[k]['confusables']=[bank[x]['word'] for x in g if x!=k and x in bank]
# Only complete bilingual lines, never invent missing or split continuation translations.
f=root/'六级翻译术语分类整理.pdf'
if f.exists():
 d=fitz.open(f)
 for page in d:
  for line in page.get_text().splitlines():
   m=re.match(r'^\s*([\u3400-\u9fff][^A-Za-z]{0,80}?)\s+([A-Za-z][^\u3400-\u9fff]{1,120})\s*$',line)
   if not m or re.search(r'[，。；：:]',m[1][-1:]):continue
   cn,en=norm(m[1]),norm(m[2]);
   for w in re.split(r'\s+/\s+',en):
    if w and not w.endswith((' of',' to',' the',' and',' for',' in',' with',' a',' an',' maintaining')):add(w,cn,'六级翻译术语分类整理（完整可读行）',['翻译术语'])
 d.close()
# Manually verified bilingual terms from the uploaded culture textbook, PDF page 43 (printed page 33).
for w,m in [('Four Noble Truths','四圣谛'),('Noble Eight-Fold Path','八正道'),('pagodas','塔'),('grottoes','石窟'),('Four Heavenly Kings','四大天王'),('Maitreya','弥勒佛'),('Great Buddha Hall','大雄宝殿'),('Sakyamuni','释迦牟尼'),('Eighteen Arhats','十八罗汉'),('White Horse Temple','白马寺'),('pilgrims','朝圣者'),('muyu','木鱼')]:
 add(w,m,'中国文化概况（PDF第43页，人工核读）',['中国文化'])
# Corpus counts: exact word forms in readable PDF text, answers separately. No new meanings extracted from corpus.
counts=Counter(); docfreq=Counter(); rawfreq=Counter(); ansfreq=Counter()
for f in sorted(root.glob('*.pdf')):
 if not re.match(r'^20(?:23|24|25|26)[.年]',f.name) or '六级' not in f.name: continue
 is_answer='解析' in f.name or '详解' in f.name
 if not is_answer and '真题' not in f.name and '原题' not in f.name: continue
 d=fitz.open(f); t=' '.join(p.get_text() for p in d); d.close(); toks=re.findall(r"[a-z]+(?:[-'][a-z]+)*",unicodedata.normalize('NFKC',t).lower())
 c=Counter(toks); readable=len(toks)>=400
 corpus.append({'file':f.name,'type':'解析' if is_answer else '原题','tokens':len(toks),'used':readable})
 if readable:
  if is_answer: ansfreq.update(c)
  else: rawfreq.update(c); docfreq.update(c.keys())
# Phrase frequency calculated by boundary regex only for short multiword entries in readable corpus not needed for ranking.
for k,a in bank.items():
 a['examCount']=rawfreq[k]; a['examDocs']=docfreq[k]; a['answerCount']=ansfreq[k]
# Rank by corpus occurrence and source evidence; classify with fixed evidence thresholds below.
ranked=sorted(bank,key=lambda k:(-docfreq[k],-rawfreq[k],-ansfreq[k],-('资料高频' in bank[k]['tags']),-('新东方' in bank[k]['tags']),len(k),k))
for i,k in enumerate(ranked):
 a=bank[k];a['frequencyRank']=i+1;a['rankBasis']='真题文本出现次数 + 资料标签 + 长度代理（非官方词频）'
 # tag exact known confusable pairs only if both exist; no generated meanings
for group in ['adapt adopt adept','affect effect','complement compliment','discrete discreet','principal principle','precede proceed','ensure insure assure','emigrate immigrate','economic economical','conscious conscientious','precedent president','stationary stationery','imply infer','sensible sensitive','access assess','elicit illicit','dairy diary','respectful respectable respective','personal personnel','loose lose','conserve converse','continual continuous','historic historical','rise raise arise arouse','efficient effective','incredible incredulous','expend expand','definite definitive']:
 keys=group.split(); existing=[k for k in keys if k in bank]
 if len(existing)>1:
  for k in existing: bank[k]['tags'].append('易混词（人工规则）');bank[k]['confusables']=list(dict.fromkeys(bank[k].get('confusables',[])+[bank[x]['word'] for x in existing if x!=k]))
words=[bank[k] for k in ranked]; out.mkdir(exist_ok=True)
meta={'entries':len(words),'singleWords':sum(' ' not in a['word'] for a in words),'sourceCounts':stats,'levels':{},'corpus':corpus,'notes':['中国文化概况扫描本未作全文 OCR；人工核读 PDF 第43页术语，其他文化词来自复习题与背诵清单。','形近词来自原始 DOCX 表格；翻译术语仅提取完整可读行，另一本六大主题资料有水印及不规则排版，未批量提取。' ,'未使用扫描页的缺失文本计算频率；仅可读文本统计词形出现次数。','部分词条来自四六级混合 TXT，不能保证每项是官方六级词；词库估计为词条，不是词族。']}
from classify_levels import apply
words,meta=apply(words,meta)
(out/'words.json').write_text(json.dumps(words,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
(out/'sources.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps({k:v for k,v in meta.items() if k!='corpus'},ensure_ascii=False));print('corpus',Counter((a['type'],a['used']) for a in corpus));print('bytes',(out/'words.json').stat().st_size)
