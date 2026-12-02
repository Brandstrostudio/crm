import sys
from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'; ok=0; bad=[]
def chk(c,m):
    global ok
    if c: ok+=1
    else: bad.append(m); print('FAIL',m)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); p=b.new_context(viewport={'width':1440,'height':900}).new_page(); errs=[]
    p.on('pageerror',lambda e:errs.append(str(e)))
    p.goto(BASE); p.fill('input[autocomplete=username]','akhil'); p.fill('input[type=password]','pass1234'); p.click('button:has-text("Sign in")')
    p.wait_for_selector('.ditem'); p.wait_for_timeout(600)
    chk(p.locator('.detailpane h3').inner_text()=='Rifuto Elevators','first project auto-selected')
    p.click('.ditem:has-text("Kanz")'); p.wait_for_timeout(500); chk('Kanz Branding' in p.locator('.detailpane').inner_text(),'detail follows click')
    p.click('.detailpane button:has-text("Add payment")'); p.fill('.detailpane input[type=number]','7500'); p.click('.detailpane button:has-text("Save payment")'); p.wait_for_timeout(900)
    chk('₹0' in p.locator('.detailpane').inner_text(),'payment shows balance 0 in panel')
    p.click('.tile:has-text("Payment due")'); p.wait_for_timeout(300); chk(p.locator('.ditem').count()==1,'filter shrinks list after payment (1 left)')
    p.click('button.cta'); p.wait_for_selector('#sheet h3:has-text("Add project")'); chk(True,'add project opens drawer'); p.click('#shade',position={'x':5,'y':5})
    p.click('.nav button:has-text("Leads")'); p.wait_for_timeout(500); chk('Prasanth' in p.inner_text('body'),'leads page on desktop')
    # tablet: no split, drawer still works
    t=b.new_context(viewport={'width':820,'height':1180}).new_page(); t.goto(BASE); t.fill('input[autocomplete=username]','ajays'); t.fill('input[type=password]','pass1234'); t.click('button:has-text("Sign in")')
    t.wait_for_selector('.card'); chk(t.locator('.split').count()==0,'tablet uses cards not split'); t.click('.card >> nth=0'); t.wait_for_selector('#sheet h3'); chk('₹' not in t.inner_text('#sheet'),'lead sees no money in tablet drawer')
    chk(not errs,'no js errors '+str(errs)); b.close()
print(ok,'passed',len(bad),'failed')
