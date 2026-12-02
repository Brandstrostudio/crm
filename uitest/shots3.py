from playwright.sync_api import sync_playwright
BASE='http://127.0.0.1:5173/'
def login(p,u):
    p.goto(BASE); p.evaluate('localStorage.clear()'); p.goto(BASE); p.fill('input[autocomplete=username]',u); p.fill('input[type=password]','pass1234'); p.click('button:has-text("Sign in")'); p.wait_for_timeout(1500)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    p=b.new_context(viewport={'width':1440,'height':900}).new_page(); login(p,'prabha'); p.screenshot(path='/tmp/p_head.png',full_page=True)
    login(p,'zameel'); p.screenshot(path='/tmp/p_owner.png',full_page=True)
    m=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2).new_page(); login(m,'velu'); m.screenshot(path='/tmp/p_day.png')
