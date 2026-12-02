from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'
JS="""()=>{const bad=[];const vw=innerWidth;
if(document.documentElement.scrollWidth>vw+1)bad.push('PAGE scrolls sideways '+document.documentElement.scrollWidth+'>'+vw);
const cards=document.querySelectorAll('.kpi,.tile,.card,.ditem,.box,.rcard,.cc,.moneyrow>div,.sum>div,.needrow,.att,.person');
cards.forEach(c=>{const r=c.getBoundingClientRect();if(r.width===0)return;
 c.querySelectorAll('*').forEach(e=>{const q=e.getBoundingClientRect();if(q.width===0||getComputedStyle(e).position==='absolute')return;
  if(q.right>r.right+1.5||q.left<r.left-1.5)bad.push((c.className.split(' ')[0])+' > '+e.tagName+'.'+(e.className||'').toString().slice(0,20)+' "'+(e.innerText||'').slice(0,24).replace(/\\n/g,' ')+'" out by '+Math.round(Math.max(q.right-r.right,r.left-q.left)));});
 if(c.scrollWidth>c.clientWidth+1&&getComputedStyle(c).overflowX==='visible')bad.push(c.className.split(' ')[0]+' content wider than box '+c.scrollWidth+'>'+c.clientWidth);});
return bad.slice(0,8)}"""
def login(p,u):
    p.goto(BASE); p.evaluate('localStorage.clear()'); p.goto(BASE); p.fill('input[autocomplete=username]',u); p.fill('input[type=password]','pass1234'); p.click('button:has-text("Sign in")'); p.wait_for_timeout(1400)
total=0
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    for (w,h) in [(320,700),(360,740),(390,844),(430,900),(768,1024),(1024,768),(1440,900)]:
        p=b.new_context(viewport={'width':w,'height':h}).new_page()
        for user,tabs in [('zameel',['Home','Projects','Leads','Assign','Team']),('akhil',['Projects','Leads']),('prabha',['Assign','Projects']),('ajays',['Assign','Projects']),('velu',['My day','Projects'])]:
            login(p,user)
            for t in tabs:
                p.click(f'.nav button:has-text("{t}")'); p.wait_for_timeout(500)
                for flt in ([None] if t!='Projects' else [None,'All active']):
                    if flt and p.locator(f'.tile:has-text("{flt}")').count(): p.click(f'.tile:has-text("{flt}")'); p.wait_for_timeout(300)
                    r=p.evaluate(JS)
                    if r: total+=len(r); print(w,user,t,flt or '',r)
            if user in('zameel','akhil'):   # open the big project detail
                p.click('.nav button:has-text("Projects")'); p.wait_for_timeout(300)
                if p.locator('.tile:has-text("All active")').count(): p.click('.tile:has-text("All active")'); p.wait_for_timeout(300)
                it=p.locator('.ditem:has-text("Extraordinarily"), .card:has-text("Extraordinarily")')
                if it.count(): 
                    it.first.click(); p.wait_for_timeout(700); r=p.evaluate(JS)
                    if r: total+=len(r); print(w,user,'detail',r)
    print('overflow problems:',total); b.close()
