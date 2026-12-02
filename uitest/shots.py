from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'
def login(page,u):
    page.goto(BASE); page.evaluate('localStorage.clear()'); page.goto(BASE)
    page.fill('input[autocomplete=username]',u); page.fill('input[type=password]','pass1234'); page.click('button:has-text("Sign in")')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    d=b.new_context(viewport={'width':1440,'height':900}); p=d.new_page(); errs=[]; p.on('pageerror',lambda e:errs.append(str(e)))
    p.goto(BASE); p.wait_for_timeout(600); p.screenshot(path='/tmp/d_login.png')
    login(p,'akhil'); p.wait_for_selector('.tile'); p.wait_for_timeout(600); p.screenshot(path='/tmp/d_board.png')
    p.click('.card >> nth=0'); p.wait_for_selector('#sheet h3'); p.wait_for_timeout(500); p.screenshot(path='/tmp/d_detail.png'); p.click('#shade',position={'x':5,'y':5})
    p.click('.tabs button:has-text("Leads")'); p.wait_for_timeout(600); p.screenshot(path='/tmp/d_leads.png')
    login(p,'zameel'); p.wait_for_selector('.kpi'); p.wait_for_timeout(900); p.screenshot(path='/tmp/d_owner.png',full_page=True)
    p.click('.tabs button:has-text("Team")'); p.wait_for_timeout(500); p.screenshot(path='/tmp/d_team.png')
    m=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2); q=m.new_page(); q.on('pageerror',lambda e:errs.append(str(e)))
    q.goto(BASE); q.wait_for_timeout(600); q.screenshot(path='/tmp/m_login.png')
    login(q,'akhil'); q.wait_for_selector('.tile'); q.wait_for_timeout(500); q.screenshot(path='/tmp/m_board.png')
    print('errors',errs); b.close()
