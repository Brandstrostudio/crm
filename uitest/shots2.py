from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'
def login(page,u):
    page.goto(BASE); page.evaluate('localStorage.clear()'); page.goto(BASE)
    page.fill('input[autocomplete=username]',u); page.fill('input[type=password]','pass1234'); page.click('button:has-text("Sign in")')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox']); errs=[]
    d=b.new_context(viewport={'width':1440,'height':900}); p=d.new_page(); p.on('pageerror',lambda e:errs.append(str(e)))
    login(p,'akhil'); p.wait_for_selector('.ditem'); p.wait_for_timeout(700); p.screenshot(path='/tmp/n_board.png')
    p.click('.ditem >> nth=1'); p.wait_for_timeout(600); p.screenshot(path='/tmp/n_board2.png')
    login(p,'zameel'); p.wait_for_selector('.kpi'); p.wait_for_timeout(900); p.screenshot(path='/tmp/n_home.png',full_page=True)
    p.click('.nav button:has-text("Leads")'); p.wait_for_timeout(600); p.screenshot(path='/tmp/n_leads.png')
    t=b.new_context(viewport={'width':820,'height':1180}); q=t.new_page(); q.on('pageerror',lambda e:errs.append(str(e)))
    login(q,'akhil'); q.wait_for_selector('.tile'); q.wait_for_timeout(700); q.screenshot(path='/tmp/n_tablet.png')
    m=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2); r=m.new_page(); r.on('pageerror',lambda e:errs.append(str(e)))
    login(r,'akhil'); r.wait_for_selector('.tile'); r.wait_for_timeout(600); r.screenshot(path='/tmp/n_phone.png')
    print('errors',errs); b.close()
