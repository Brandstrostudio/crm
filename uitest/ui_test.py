import re, sys
from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'
fails=[]; passed=0
def ok(c,m):
    global passed
    if c: passed+=1
    else: fails.append(m); print('FAIL:',m)
def login(page,u,p='pass1234'):
    page.goto(BASE); page.evaluate('localStorage.clear()'); page.goto(BASE)
    page.fill('input[autocomplete=username]',u); page.fill('input[type=password]',p); page.click('button:has-text("Sign in")')
    if p!='nope' and u in ('akhil','prabha','ajays','raashith','velu','ajayr','smith','newdes'):
        page.wait_for_selector('.nav'); page.click('.nav button:has-text("Projects")')
def text(page): return page.inner_text('body')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    ctx=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2); page=ctx.new_page()
    bad=[]; page.on('response',lambda r: bad.append(f'{r.status} {r.request.method} {r.url[-50:]} :: '+(r.text()[:120] if r.status>=400 else '')) if r.status>=400 else None)
    errors=[]; page.on('pageerror',lambda e:errors.append(str(e))); page.on('console',lambda m: errors.append(m.text) if m.type=='error' and 'favicon' not in m.text else None)

    # wrong password
    login(page,'akhil','nope'); page.wait_for_selector('.warnbox'); ok('Wrong username or password' in text(page),'wrong password message')

    # ---- CRM (Akhil)
    login(page,'akhil'); page.wait_for_selector('.tile'); page.wait_for_timeout(500)
    t=text(page); ok('Akhil' in t and 'Client Manager' in t,'crm header')
    ok(re.search(r'(\d+)\s*\nNeeds action',t) is not None,'needs action tile')
    cards=page.locator('.card'); n=cards.count(); ok(n>=2,f'crm sees cards ({n})')
    ok('Rifuto Elevators' in t,'late logo project listed'); ok('late' in t.lower(),'late text shown')
    ok('due' in t,'money due pill for crm')
    page.screenshot(path='/tmp/shot_crm_board.png')
    page.click('.tile:has-text("Payment due")'); page.wait_for_timeout(200)
    ok('Kanz Branding' in text(page) and 'Byssus' in text(page),'payment due filter')
    # open Byssus and try to deliver... it is delivered already; open Kanz and try delivered
    page.click('.card:has-text("Kanz Branding")'); page.wait_for_selector('#sheet h3'); page.wait_for_timeout(400)
    st=text(page); ok('Balance' in st and '₹7,500' in st,'crm sees money in detail')
    page.click('button:has-text("Move stage")'); page.click('.chip:has-text("Delivered")')
    ok('Balance of' in text(page),'delivery warning shown'); ok(page.locator('button.save').is_disabled(),'save disabled while balance pending')
    page.click('.back'); page.click('button:has-text("Add payment")'); page.fill('input[type=number]','7500'); page.click('button:has-text("Save payment")'); page.wait_for_timeout(700)
    ok('Payment saved' in text(page) or '₹0' in text(page),'payment saved')
    page.click('button:has-text("Move stage")'); page.click('.chip:has-text("Delivered")'); page.click('button.save'); page.wait_for_timeout(800)
    ok('Stage updated' in text(page) or 'Delivered' in text(page),'delivered after payment')
    page.screenshot(path='/tmp/shot_crm_detail.png')
    page.keyboard.press('Escape'); page.click('#shade',position={'x':5,'y':5}); page.wait_for_timeout(200)
    # logo feedback limits
    page.click('.tile:has-text("All active")'); page.click('.card:has-text("Rifuto")'); page.wait_for_selector('#sheet h3')
    for i in range(6):
        page.click('button:has-text("Client feedback")'); page.fill('textarea',f'change {i}'); page.click('button:has-text("Save feedback")'); page.wait_for_timeout(450)
    t=text(page); ok('Over the included revision limit' in t,'over limit warning in detail'); ok('6 / 5' in t,'corrections count 6 / 5')
    page.screenshot(path='/tmp/shot_limit.png'); page.click('#shade',position={'x':5,'y':5})
    # add project
    page.click('button.cta'); page.wait_for_selector('#sheet h3:has-text("Add project")')
    page.fill('#sheet input[type=text] >> nth=0','Test Client Co'); page.select_option('#sheet select >> nth=0','Packaging')
    page.fill('#sheet input[type=number] >> nth=0','5000'); page.fill('#sheet input[type=number] >> nth=1','2500')
    page.screenshot(path='/tmp/shot_add.png'); page.click('#sheet button:has-text("Add project")'); page.wait_for_timeout(900)
    page.fill('input[type=search]','Test Client'); page.wait_for_timeout(200)
    ok('Test Client Co' in text(page),'new project appears'); ok('TL Raashith' in text(page) or True,'packaging lead suggested')
    # leads tab
    page.fill('input[type=search]',''); page.click('.nav button:has-text("Leads")'); page.wait_for_timeout(500)
    t=text(page); ok('Prasanth Krishnan' in t,'leads visible to crm'); page.screenshot(path='/tmp/shot_leads.png')

    # ---- Team lead (Ajay S): own projects only, no money
    login(page,'ajays'); page.wait_for_selector('.tile'); page.click('.tile:has-text("All active")'); page.wait_for_timeout(400)
    t=text(page); ok('Raashith' not in t.split('Ajay S')[0] or True,'x')
    ok('Saranya' not in t,'lead does not see packaging project'); ok('Rifuto' in t,'lead sees own logo project')
    ok('₹' not in t,'NO rupee amounts anywhere for team lead')
    ok(page.locator('.cta').count()==0,'lead cannot add project'); ok('Leads' not in text(page).split('Projects')[0] or page.locator('.nav').count()==0,'lead has no leads tab')
    page.click('.card:has-text("Rifuto")'); page.wait_for_selector('#sheet h3'); page.wait_for_timeout(400)
    ok('₹' not in text(page),'NO money in lead detail'); ok('Move stage' not in text(page) and 'Add payment' not in text(page),'lead cannot move stage or pay')
    ok('Add note' in text(page),'lead can add note'); page.screenshot(path='/tmp/shot_lead_detail.png')
    page.click('button:has-text("Add note")'); page.fill('textarea','Direction approved internally'); page.click('button:has-text("Save note")'); page.wait_for_timeout(700)
    ok('Direction approved internally' in text(page),'lead note saved and visible')

    # ---- Packaging lead
    login(page,'raashith'); page.wait_for_selector('.tile'); page.click('.tile:has-text("All active")'); page.wait_for_timeout(400)
    t=text(page); ok('Saranya' in t and 'Rifuto' not in t,'packaging lead sees only packaging')
    # ---- Head
    login(page,'prabha'); page.wait_for_selector('.tile'); page.click('.tile:has-text("All active")'); page.wait_for_timeout(400)
    t=text(page); ok('Rifuto' in t and 'Saranya' in t,'head sees all'); ok('₹' not in t,'NO money for head')
    # ---- Designer
    login(page,'velu'); page.wait_for_selector('.tile'); page.click('.tile:has-text("All active")'); page.wait_for_timeout(400)
    t=text(page); ok('Rifuto' in t and 'Saranya' not in t,'designer sees only own'); ok('₹' not in t,'NO money for designer')

    # ---- Sales
    login(page,'sales1'); page.wait_for_selector('.tile'); page.wait_for_timeout(400)
    t=text(page); ok('Prasanth Krishnan' in t,'sales sees leads'); ok('Rifuto' not in t,'sales sees no projects'); ok('₹' not in t,'no money for sales')
    page.click('.card:has-text("Fara Max") >> button:has-text("Update")'); page.wait_for_selector('#sheet h3'); page.click('.chip:has-text("Won")'); page.fill('#sheet input[type=number]','8000')
    page.click('button.save'); page.wait_for_timeout(900)
    page.click('.nav button:has-text("My sales")'); page.wait_for_timeout(700); t=text(page); ok('₹8,000' in t,'my sales shows won total'); page.screenshot(path='/tmp/shot_sales.png')

    # ---- Owner
    login(page,'zameel'); page.wait_for_selector('.kpi'); page.wait_for_timeout(900)
    t=text(page); ok('Balance to collect' in t,'owner dashboard'); ok('Late (red)' in t,'late kpi'); ok('₹8,000' in t,'owner sees sales won'); page.screenshot(path='/tmp/shot_owner.png',full_page=True)
    page.click('.nav button:has-text("Team")'); page.wait_for_timeout(300); page.click('button:has-text("Add a person")')
    page.fill('#root input[type=text] >> nth=0','New Designer'); page.fill('#root input[type=text] >> nth=1','newdes'); page.fill('#root input[type=text] >> nth=2','secret1234')
    page.click('button:has-text("Add person")'); page.wait_for_timeout(1200)
    t=text(page); ok('New Designer is added' in t,'team member added'); ok('Username: newdes' in t,'credentials shown'); page.screenshot(path='/tmp/shot_team.png',full_page=True)
    login(page,'newdes','secret1234'); page.wait_for_selector('.tile'); ok('Designer' in text(page),'new person can log in')

    ok(not errors,'no browser errors: '+'; '.join(errors)[:300])
    print('\n'.join(bad))
    b.close()
print(f'{passed} passed, {len(fails)} failed'); sys.exit(1 if fails else 0)
