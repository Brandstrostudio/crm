from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'; ok=0
def chk(c,m):
    global ok
    if c: ok+=1
    else: print('FAIL',m)
def login(b,u,w=390,h=844):
    p=b.new_context(viewport={'width':w,'height':h}).new_page(); p.on('pageerror',lambda e:print('JSERR',e))
    p.goto(BASE); p.fill('input[autocomplete=username]',u); p.fill('input[type=password]','pass1234'); p.click('button:has-text("Sign in")'); p.wait_for_timeout(1200); return p
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    # CRM sends a brief
    a=login(b,'akhil'); a.click('.nav button:has-text("Projects")'); a.wait_for_timeout(400); a.click('.card:has-text("Kanz")'); a.wait_for_selector('#sheet'); a.click('#sheet button:has-text("Brief for team")'); a.fill('#sheet textarea','Client wants bold red and gold, launch in Jan'); a.click('#sheet button:has-text("Send brief")'); a.wait_for_timeout(900)
    chk('Client brief' in a.inner_text('#sheet'),'brief logged in history'); 
    # team lead Ajay S: needs assigning, assign Kanz to Velu
    t=login(b,'ajays'); chk(t.locator('.nav button.on').inner_text()=='Assign','lead lands on Assign')
    chk('need' in t.inner_text('.emerg'),'emergency banner'); chk('Kanz' in t.inner_text('.needrow >> nth=0') or t.locator('.needrow').count()>=1,'needs-assigning rows')
    chk('₹' not in t.inner_text('body'),'lead sees no money on assign page')
    chk('Client wants bold red' in t.inner_text('body'),'lead sees client brief')
    row=t.locator('.needrow:has-text("Kanz")'); row.locator('button:has-text("Assign")').click(); row.locator('select').select_option(label=row.locator('select option:has-text("Velu")').first.inner_text()); row.locator('input[type=text]').fill('Start with 3 concepts'); row.locator('button.save').click(); t.wait_for_timeout(1000)
    chk(t.locator('.needrow:has-text("Kanz")').count()==0,'Kanz leaves needs-assigning after assign')
    # designer Velu: My day, sees Kanz, submits report
    d=login(b,'velu'); chk(d.locator('.nav button.on').inner_text()=='My day','designer lands on My day')
    chk('Kanz' in d.inner_text('.reports'),'designer sees assigned project'); chk('₹' not in d.inner_text('body'),'designer sees no money')
    d.locator('.rcard:has-text("Kanz") textarea').fill('Finished 2 concept sketches'); d.locator('.rcard:has-text("Kanz") .chip2:has-text("Sent for review")').click(); d.locator('.rcard:has-text("Kanz") button.save').click(); d.wait_for_timeout(1000)
    chk('REPORTED' in d.inner_text('.rcard:has-text("Kanz")').upper() or 'Reported' in d.inner_text('.rcard:has-text("Kanz")'),'report saved')
    # designer cannot see unassigned others
    chk('Dindigul' not in d.inner_text('body'),'designer sees only own')
    # another designer cannot assign (no such tab); head sees all + report
    h=login(b,'prabha'); chk('Assign' in h.inner_text('.nav'),'head has Assign tab'); chk('Finished 2 concept sketches' in h.inner_text('body'),'head sees todays report'); chk('Velu' in h.inner_text('body'),'head sees workload')
    chk('₹' not in h.inner_text('body'),'head sees no money')
    # founder dashboard
    z=login(b,'zameel',1440,900); txt=z.inner_text('body')
    for k in ['Team workload','Reports today','Leads this month','Biggest pending payments','Need a designer','Velu']: chk(k in txt,'owner dash has '+k)
    z.click('.nav button:has-text("Assign")'); z.wait_for_timeout(600); chk('Who is working on what' in z.inner_text('body'),'owner assign tab')
    # permission: designer calling assign RPC directly must fail
    r=d.evaluate("""async()=>{const s=JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.includes('auth-token'))));const r=await fetch('http://127.0.0.1:54321/rest/v1/rpc/assign_designer',{method:'POST',headers:{'content-type':'application/json',apikey:'x',authorization:'Bearer '+s.access_token},body:JSON.stringify({pid:'00000000-0000-0000-0000-000000000000',p_designer:null})});return r.status}""")
    chk(r>=400,'designer cannot call assign_designer (status %s)'%r)
    b.close()
print(ok,'checks passed')
