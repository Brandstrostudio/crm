from playwright.sync_api import sync_playwright
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    for w in (360,390,430):
        p=b.new_context(viewport={'width':w,'height':800},is_mobile=True,has_touch=True).new_page()
        p.goto('http://127.0.0.1:5173/'); p.fill('input[autocomplete=username]','zameel'); p.fill('input[type=password]','pass1234'); p.click('button:has-text("Sign in")'); p.wait_for_timeout(1200)
        p.click('.nav button:has-text("Leads")'); p.wait_for_timeout(800)
        r=p.evaluate("""()=>{const o=[];const vw=document.documentElement.clientWidth;document.querySelectorAll('body *').forEach(e=>{const q=e.getBoundingClientRect();if(q.right>vw+1&&q.width>0){let a=e,inScroll=false;while(a&&a!==document.body){const c=getComputedStyle(a);if(['auto','scroll'].includes(c.overflowX)){inScroll=true;break}a=a.parentElement}if(!inScroll)o.push(e.tagName+'.'+(e.className||'').toString().slice(0,18)+' '+Math.round(q.right)+' "'+(e.innerText||'').slice(0,30).replace(/\\n/g,' ')+'"')}});return {docW:document.documentElement.scrollWidth,vw,o:o.slice(0,6)}}""")
        print(w,r)
    b.close()
