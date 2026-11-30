"""Non-quota, evidence-based learning priority. No invented corpus counts or meanings."""
from collections import Counter
from pathlib import Path
import json


def classify(a):
    tags=set(a.get('tags', [])); docs=a.get('examDocs',0); ans=a.get('answerCount',0)
    if docs>=6: return 'L1', f'原题覆盖 {docs} 套（至少6套）'
    if docs>=2: return 'L2', f'原题覆盖 {docs} 套（2–5套）'
    if '资料高频' in tags: return 'L2', '背诵清单标记高频'
    if docs==1: return 'L3', '可读原题覆盖1套'
    if ans>=2: return 'L3', f'可读解析出现 {ans} 次（非原题频次）'
    if '写译搭配' in tags: return 'L3', '写译教材专项搭配'
    if '新东方' in tags and '资料低频' not in tags: return 'L3', '新东方六级词条，未标低频'
    if tags & {'新东方','形近词册','资料低频','翻译术语','中国文化'} or ans: return 'L4', '低频、专项资料或少量解析证据'
    return 'L5', '混合词库补充词；六级优先级待核实'


def apply(words, meta):
    for a in words:
        a['level'], a['levelBasis']=classify(a)
        a['rankBasis']='原题词形覆盖及次数、解析、资料标签排序（非官方词频排名）'
    meta['levels']=dict(sorted(Counter(a['level'] for a in words).items()))
    meta['classificationVersion']='evidence-threshold-v2'
    meta['classificationRules']={'L1':'原题覆盖≥6套','L2':'原题覆盖2–5套或资料高频','L3':'原题覆盖1套、解析≥2次、写译搭配或新东方非低频词','L4':'其他低频、形近词、文化/翻译术语或少量解析证据','L5':'其余补充词，优先级待核实'}
    meta['notes']=[n for n in meta.get('notes',[]) if not n.startswith('V2：')]+['V2：阈值按优先顺序匹配，不按配额分配；不是实测记忆难度。原题覆盖是试卷数而非独立考次，共享材料和说明文字可能重复。','V2：多词短语未进行连续短语匹配，原题及解析零值表示未统计，不表示未出现；按资料标签分类。']
    return words,meta

if __name__=='__main__':
    p=Path(__file__).resolve().parents[1]/'public'; w=json.loads((p/'words.json').read_text()); m=json.loads((p/'sources.json').read_text()); w,m=apply(w,m); (p/'words.json').write_text(json.dumps(w,ensure_ascii=False,separators=(',',':')),encoding='utf-8'); (p/'sources.json').write_text(json.dumps(m,ensure_ascii=False,indent=2),encoding='utf-8'); print(m['levels'])
