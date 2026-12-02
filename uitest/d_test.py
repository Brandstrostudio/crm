import subprocess
from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'; ok=0
def chk(c,m):
    global ok
    if c: ok+=1
    else: print('FAIL',m)
def login(b,u,w=390,h=844):
    p=b.new_context(viewport={'width':w,'height':h},accept_downloads=True).new_page(); p.on('pageerror',lambda e:print('JSERR',e))
    p.goto(BASE); p.fill('input[autocomplete=username]',u); p.fill('input[type=password]','pass1234'); p.click('button:has-text("Sign in")'); p.wait_for_timeout(1300); return p
def rpc(p,fn,body):
    return p.evaluate("""async([fn,body])=>{const k=Object.keys(localStorage).find(k=>k.includes('auth-token'));const x=JSON.parse(localStorage.getItem(k));const r=await fetch('http://127.0.0.1:54321/rest/v1/rpc/'+fn,{method:'POST',headers:{'content-type':'application/json',apikey:'x',authorization:'Bearer '+x.access_token},body:JSON.stringify(body)});return [r.status, (await r.text()).slice(0,160)]}""",[fn,body])
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    a=login(b,'akhil')
    r=rpc(a,'create_project',{'p_client':'Disco Tester','p_phone':'9876500123','p_brand':'Spice Hub','p_service':'Logo','p_total':8000,'p_advance':3000,'p_start':'2026-11-27','p_designer':None,'p_lead':None}); chk(r[0]<300,'created project %s'%r[1])
    a.click('button.round[aria-label=Refresh]'); a.wait_for_timeout(800); a.click('.nav button:has-text("Projects")'); a.wait_for_timeout(400)
    a.fill('input[type=search]','Disco'); a.wait_for_timeout(400); a.click('.card:has-text("Disco Tester")'); a.wait_for_selector('#sheet'); 
    chk('Start discovery call' in a.inner_text('#sheet'),'start discovery button')
    a.click('#sheet button:has-text("Start discovery call")'); a.wait_for_selector('.disc'); a.wait_for_timeout(500)
    chk('0 of' in a.inner_text('.disc') and 'Google Meet' in a.inner_text('.disc'),'page + progress + meet')
    chk(a.locator('a:has-text("Start a new Google Meet")').get_attribute('href')=='https://meet.new','meet.new link')
    a.fill('input[placeholder^="Paste the Meet"]','meet.google.com/abc-defg-hij'); a.wait_for_timeout(300); chk(a.locator('a:has-text("Join this Meet")').count()==1,'join link appears')
    chk(a.locator('a:has-text("Send the link to the client")').count()==1,'whatsapp invite')
    ta=a.locator('.dq textarea'); ta.nth(0).fill('We make homemade masala powders for families.'); a.wait_for_timeout(300)
    a.locator('.dq:has(textarea) .chip:has-text("Client-stated")').first.click(); ta.nth(1).fill('தாத்தாவின் செய்முறை'); ta.nth(2).fill('Fresh grinding every week')
    a.wait_for_timeout(2500); chk('Saved' in a.inner_text('.disc'),'autosaved')
    a.click('.dsh:has-text("Personality")'); a.wait_for_timeout(300)
    a.click('button:has-text("Add a reference logo")'); a.click('button:has-text("Add a reference logo")'); a.click('button:has-text("Add a reference logo")')
    for i in range(3):
        a.locator('.react').nth(i).locator('.chip:text-is("Like")' if i==0 else '.chip:text-is("Dislike")').click(); a.locator('.react').nth(i).locator('input[placeholder^="One sentence"]').fill('feels %d too heavy'%i)
    a.wait_for_timeout(2200)
    chk('must-ask' in a.inner_text('.disc'),'sections show progress')
    a.screenshot(path='/tmp/d1.png',full_page=True)
    a.click('button:has-text("End call and build the brief")'); a.wait_for_selector('.qprev',timeout=15000); a.wait_for_timeout(2500)
    txt=a.inner_text('.qprev'); chk('BRIEF CONFIRMATION' in txt and 'homemade masala' in txt and 'தாத்தாவின்' in txt,'brief shows answers')
    chk('(client-stated)' in txt,'client-stated tag'); chk('CLIENT INPUT REQUIRED' in txt,'open points tag'); chk('three concepts by day 7' in txt,'logo timeline sentence'); chk('Dislike' in txt and 'too heavy' in txt,'reactions in brief')
    chk('How We' not in txt and 'what we use' not in txt.lower(),'no internal text')
    with a.expect_download(timeout=60000) as d: a.click('button:has-text("Download PDF")')
    d.value.save_as('/tmp/brief.pdf'); print(subprocess.run(['pdfinfo','/tmp/brief.pdf'],capture_output=True,text=True).stdout.split('Pages:')[1].split('\n')[0].strip(),'pdf pages')
    subprocess.run(['pdftoppm','-r','55','-png','/tmp/brief.pdf','/tmp/brief'])
    # creative team can't see it yet
    t=login(b,'ajays'); chk(rpc(t,'save_discovery',{'pid':'00000000-0000-0000-0000-000000000000','p_meet':'','p_answers':{},'p_reactions':[],'p_decision':''})[0]>=400,'lead cannot write discovery')
    a.click('button:has-text("I have sent it to the client")'); a.wait_for_timeout(900); chk('Sent. Waiting' in a.inner_text('.disc'),'status sent')
    a.click('button:has-text("Client replied")'); a.click('button:has-text("Yes, the client confirmed")'); a.wait_for_timeout(1200); chk('Confirmed by the client' in a.inner_text('.disc'),'status confirmed')
    chk(a.locator('textarea').count()==0 or a.locator('.dq').count()==0,'locked after confirm')
    a.click('.back'); a.wait_for_timeout(1500)
    a.click('.nav button:has-text("Projects")'); a.wait_for_timeout(300); a.fill('input[type=search]','Disco'); a.wait_for_timeout(400); chk('Client meeting pending' not in a.inner_text('.card:has-text("Disco Tester")'),'meeting_at set by confirm')
    # creative head can now see the brief
    pr=login(b,'prabha'); pr.click('.nav button:has-text("Projects")'); pr.wait_for_timeout(500); pr.fill('input[type=search]','Disco'); pr.wait_for_timeout(500); pr.click('.card:has-text("Disco Tester")'); pr.wait_for_selector('#sheet')
    chk('View client brief' in pr.inner_text('#sheet'),'head sees brief button'); chk('₹' not in pr.inner_text('#sheet'),'no money for head')
    pr.click('#sheet button:has-text("View client brief")'); pr.wait_for_selector('.qprev'); chk('homemade masala' in pr.inner_text('.qprev'),'head reads brief'); chk(pr.locator('button:has-text("Share PDF")').count()==0,'head cannot share to client')
    # sales cannot read discovery
    s=login(b,'sales1'); chk(s.evaluate("""async()=>{const k=Object.keys(localStorage).find(k=>k.includes('auth-token'));const x=JSON.parse(localStorage.getItem(k));const r=await fetch('http://127.0.0.1:54321/rest/v1/discovery?select=*',{headers:{apikey:'x',authorization:'Bearer '+x.access_token}});return (await r.json()).length}""")==0,'sales sees no discovery rows')
    print(ok,'checks passed'); b.close()
