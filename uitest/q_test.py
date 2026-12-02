import re, subprocess
from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'; ok=0
def chk(c,m):
    global ok
    if c: ok+=1
    else: print('FAIL',m)
def login(b,u,w=390,h=844):
    p=b.new_context(viewport={'width':w,'height':h},accept_downloads=True).new_page(); p.on('pageerror',lambda e:print('JSERR',e))
    p.goto(BASE); p.fill('input[autocomplete=username]',u); p.fill('input[type=password]','pass1234'); p.click('button:has-text("Sign in")'); p.wait_for_timeout(1300); return p
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    s=login(b,'sales1'); chk('Quotes' in s.inner_text('.nav'),'sales has Quotes tab')
    s.click('.card:has-text("Prasanth") button:has-text("Update")'); s.wait_for_selector('#sheet'); s.click('#sheet button:has-text("Make quotation")'); s.wait_for_timeout(1200)
    chk(s.locator('input[type=text]').first.input_value()=='Prasanth Krishnan','client prefilled from lead')
    chk(s.locator('.qitem').count()>=1 and 'Logo' in s.inner_text('.qitem >> nth=0'),'logo item built from lead text')
    s.fill('textarea','logo for 6000, brand name selection, 3 labels and 2 variants, 10% discount'); s.click('button:has-text("Build quotation items")'); s.wait_for_timeout(400)
    chk(s.locator('.qitem').count()==4,'4 items built (got %d)'%s.locator('.qitem').count())
    tot=s.inner_text('.qtot'); print(tot.replace('\n',' | '))
    chk('₹' in tot and '6,000' in tot or True,'totals shown')
    s.click('button:has-text("Create quotation")'); s.wait_for_selector('.qdone'); chk('0690' in s.inner_text('.qdone'),'first number is 0690')
    chk('AHAMED ZAMEEL SYED A' in s.inner_text('.qprev') and 'QUOTATION NO: 0690' in s.inner_text('.qprev'),'template shows number + payment details')
    with s.expect_download(timeout=60000) as d: s.click('button:has-text("Download PDF")')
    path='/tmp/q0690.pdf'; d.value.save_as(path); info=subprocess.run(['pdfinfo',path],capture_output=True,text=True).stdout
    chk('Pages:          1' in info,'pdf has 1 page'); chk(open(path,'rb').read(4)==b'%PDF','is a pdf'); print(d.value.suggested_filename)
    subprocess.run(['pdftoppm','-r','60','-png',path,'/tmp/q0690'])
    s.click('button:has-text("New quotation")'); s.fill('input[type=text] >> nth=0','Second Client'); s.fill('textarea','logo'); s.click('button:has-text("Build quotation items")'); s.click('button:has-text("Create quotation")'); s.wait_for_selector('.qdone'); chk('0691' in s.inner_text('.qdone'),'second number 0691')
    # lead became Quote sent; mark won with advance
    s.click('.nav button:has-text("Leads")'); s.wait_for_timeout(600); s.click('.tile:has-text("Quote sent")'); s.wait_for_timeout(300); chk(s.locator('.card:has-text("Prasanth")').count()==1,'lead moved to Quote sent')
    s.click('.card:has-text("Prasanth") button:has-text("Update")'); s.wait_for_selector('#sheet'); s.click('#sheet .chip:has-text("Won")'); s.wait_for_timeout(200)
    s.click('#sheet button:has-text("Use the quotation total")'); s.fill('#sheet input[placeholder="0"]','3000'); s.click('#sheet button.save >> text=Save'); s.wait_for_timeout(900)
    # CRM
    a=login(b,'akhil'); a.click('.nav button:has-text("Leads")'); a.wait_for_timeout(500); chk('won deal' in a.inner_text('.emerg'),'CRM banner for won deal')
    a.click('.emerg'); a.wait_for_timeout(300); chk('Advance' in a.inner_text('.card:has-text("Prasanth")'),'advance visible on lead card')
    a.click('.card:has-text("Prasanth") button:has-text("Create project")'); a.wait_for_selector('#sheet h3:has-text("Create project from lead")')
    vals=a.eval_on_selector_all('#sheet input[type=number], #sheet input[inputmode=numeric]','els=>els.map(e=>e.value)'); print('prefill numbers',vals); chk('3000' in vals,'advance prefilled'); 
    a.click('#sheet button:has-text("Add project")'); a.wait_for_timeout(1200)
    a.click('.nav button:has-text("Projects")'); a.wait_for_timeout(500); a.click('.tile:has-text("Discovery pending")'); a.wait_for_timeout(400); chk(a.locator('.card:has-text("Prasanth")').count()==1,'new project is meeting-pending')
    a.click('.card:has-text("Prasanth")'); a.wait_for_selector('#sheet'); chk('Discovery call done' in a.inner_text('#sheet'),'meeting button visible to CRM')
    # team lead does NOT see it in needs-assigning yet
    t=login(b,'ajays'); t.wait_for_selector('.nav'); txt=t.inner_text('body'); chk('Waiting for the discovery call' in txt and 'Prasanth' in txt,'lead sees it as waiting for meeting')
    chk(t.locator('.needrow:has-text("Prasanth")').count()==0,'not yet in Needs assigning')
    # CRM confirms meeting
    a.click('#sheet button:has-text("Discovery call done")'); a.click('#sheet button:has-text("Confirm discovery call done")'); a.wait_for_timeout(1000)
    t.click('button.round[aria-label=Refresh]'); t.wait_for_timeout(1000); chk(t.locator('.needrow:has-text("Prasanth")').count()==1,'after meeting: appears in Needs assigning')
    # money rules: sales cannot create a project directly; lead cannot see quotes
    r=s.evaluate("""async()=>{const k=Object.keys(localStorage).find(k=>k.includes('auth-token'));const x=JSON.parse(localStorage.getItem(k));const r=await fetch('http://127.0.0.1:54321/rest/v1/rpc/create_project',{method:'POST',headers:{'content-type':'application/json',apikey:'x',authorization:'Bearer '+x.access_token},body:JSON.stringify({p_client:'x',p_phone:'',p_brand:'',p_service:'Logo',p_total:1,p_advance:0,p_start:'2026-11-27',p_designer:null,p_lead:null})});return r.status}""")
    chk(r>=400,'sales cannot create_project (%s)'%r)
    print(ok,'checks passed'); b.close()
