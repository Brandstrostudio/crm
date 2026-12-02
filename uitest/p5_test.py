from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'; ok=0
def chk(c,m):
    global ok
    if c: ok+=1
    else: print('FAIL',m)
def login(b,u,w=390,h=844):
    p=b.new_context(viewport={'width':w,'height':h}).new_page(); p.on('pageerror',lambda e:print('JSERR',e))
    p.goto(BASE); p.fill('input[autocomplete=username]',u); p.fill('input[type=password]','pass1234'); p.click('button:has-text("Sign in")'); p.wait_for_timeout(1300); return p
def rpc(p,fn,body):
    return p.evaluate("""async([fn,body])=>{const k=Object.keys(localStorage).find(k=>k.includes('auth-token'));const x=JSON.parse(localStorage.getItem(k));const r=await fetch('http://127.0.0.1:54321/rest/v1/rpc/'+fn,{method:'POST',headers:{'content-type':'application/json',apikey:'x',authorization:'Bearer '+x.access_token},body:JSON.stringify(body)});return [r.status,(await r.text()).slice(0,160)]}""",[fn,body])
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    a=login(b,'akhil')
    chk('Discovery' in a.inner_text('.nav'),'CRM has Discovery tab'); chk(a.locator('.nav button.on').inner_text().startswith('Discovery'),'Discovery is the first tab')
    chk('No new discovery calls' in a.inner_text('body'),'old clients: nothing waiting')
    for n in ('New Client One','New Client Two'):
        r=rpc(a,'create_project',{'p_client':n,'p_phone':'98765001%02d'%len(n),'p_brand':'B','p_service':'Logo','p_total':8000,'p_advance':3000,'p_start':'2026-11-27','p_designer':None,'p_lead':None}); chk(r[0]<300,'create '+n)
    a.click('button.round[aria-label=Refresh]'); a.wait_for_timeout(900)
    chk('Discovery (2)' in a.inner_text('.nav'),'tab shows count 2 (%s)'%a.inner_text('.nav').replace('\n',' '))
    a.click('.nav button:has-text("Discovery")'); a.wait_for_timeout(500)
    chk(a.locator('.card').count()==2,'two new clients listed'); chk('Not started' in a.inner_text('.card >> nth=0'),'status not started'); chk('Advance' in a.inner_text('.card >> nth=0'),'CRM sees advance')
    a.screenshot(path='/tmp/p5a.png',full_page=True)
    # done outside the portal
    a.click('.card:has-text("New Client One") button:has-text("Discovery done")'); a.wait_for_selector('#sheet h3:has-text("Discovery call done")')
    a.click('#sheet .chip:has-text("Phone call")'); a.fill('#sheet textarea','Wants a bold red logo'); a.click('#sheet button:has-text("Confirm discovery call done")'); a.wait_for_timeout(1200)
    chk(a.locator('.card').count()==1 and 'New Client Two' in a.inner_text('.card'),'done client leaves the list')
    pr=login(b,'prabha'); pr.wait_for_timeout(600); chk('New Client One' in pr.inner_text('body'),'creative head now sees New Client One to assign'); chk('New Client Two' not in pr.inner_text('.needrow >> nth=0') ,'Two not yet')
    # start portal discovery for Two
    a.click('button:has-text("Start discovery call")'); a.wait_for_selector('.disc'); a.click('.back'); a.wait_for_timeout(800); a.click('.nav button:has-text("Discovery")'); a.wait_for_timeout(500)
    chk('Continue discovery call' in a.inner_text('.card') or 'Call in progress' in a.inner_text('.card') or 'Not started' in a.inner_text('.card'),'list after returning')
    # closed deal from another source
    a.click('.nav button:has-text("Leads")'); a.wait_for_timeout(500); a.click('button.cta:has-text("Add closed deal")'); a.wait_for_selector('#sheet h3:has-text("Add a closed deal")')
    a.fill('#sheet input[type=text] >> nth=0','Referral Ravi'); a.fill('#sheet input[type=tel]','9000011111'); a.click('#sheet .chip:has-text("Referral")')
    a.fill('#sheet input[type=number] >> nth=0','12000'); a.fill('#sheet input[type=number] >> nth=1','5000'); a.click('#sheet button:has-text("Add deal and create project")')
    a.wait_for_selector('#sheet h3:has-text("Create project from lead")'); vals=a.eval_on_selector_all('#sheet input[type=number]','e=>e.map(x=>x.value)'); chk(vals[:2]==['12000','5000'],'project form prefilled %s'%vals)
    a.click('#sheet button:has-text("Add project")'); a.wait_for_timeout(1500)
    a.click('.nav button:has-text("Discovery")'); a.wait_for_timeout(500); chk('Referral Ravi' in a.inner_text('body'),'closed-deal client appears in new discovery calls')
    a.click('.nav button:has-text("Leads")'); a.wait_for_timeout(500); a.click('.tile:has-text("Won")'); a.wait_for_timeout(400); chk('Referral Ravi' in a.inner_text('body') and 'Referral' in a.inner_text('.card:has-text("Referral Ravi")'),'lead saved with source pill')
    # permissions
    s=login(b,'sales1'); chk(rpc(s,'add_closed_deal',{'p_name':'x','p_phone':'1','p_brand':'','p_service':'Logo','p_source':'Other','p_amount':100,'p_advance':0})[0]>=400,'sales cannot add closed deal')
    chk(rpc(a,'add_closed_deal',{'p_name':'x','p_phone':'1','p_brand':'','p_service':'Logo','p_source':'Other','p_amount':100,'p_advance':500})[0]>=400,'advance > amount rejected')
    print(ok,'checks passed'); b.close()
