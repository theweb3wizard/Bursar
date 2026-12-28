"""Optional browser acceptance test. Run in recovery/ with Playwright and Chromium."""
import tempfile, subprocess, json, os, urllib.request, uuid
from pathlib import Path
from playwright.sync_api import sync_playwright

with tempfile.TemporaryDirectory() as home, sync_playwright() as pw:
    env = dict(PATH=os.environ['PATH'], BURSAR_HOME=home)
    subprocess.run(['node','cli.js','init'],env=env,check=True)
    service = subprocess.Popen(['node','cli.js','serve'],env=env,stdout=subprocess.PIPE)
    try:
        url = service.stdout.readline().decode().strip()
        assert url == 'http://127.0.0.1:4317'
        config = json.loads(Path(home,'config.json').read_text())
        merchant, _, reader = config['tokens']
        body = dict(key=str(uuid.uuid4()),payer='0x'+'ab'*20,payee='0x'+'cd'*20,amount='10000',
                    token='0x20c'+'0'*37,requestDigest='a'*64,chain=42431)
        req = urllib.request.Request(url+'/cases',json.dumps(body).encode(),
              {'Authorization':'Bearer '+merchant['secret'],'Content-Type':'application/json'})
        with urllib.request.urlopen(req) as r:
            assert json.load(r)['state']=='denied'
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
        for width in [1280,375]:
            page=browser.new_page(viewport={'width':width,'height':900})
            errors=[]
            page.on('pageerror',lambda err:errors.append(err))
            page.goto(url)
            for i,end in enumerate(['ready','ready','refund_review','refund_review','review','review','denied']):
                page.locator('#cases button').nth(i).click()
                for _ in range(7):
                    if 'Replay' in page.inner_text('#step'):break
                    page.click('#step')
                assert page.inner_text('#badge').lower()==end
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            with page.expect_download() as d:
                page.click('#export')
            assert json.load(open(d.value.path()))['source']=='synthetic'
            page.click('#ops')
            page.fill('input',reader['secret'])
            page.click('form button:first-of-type')
            page.wait_for_selector('#cases button')
            assert 'denied' in page.inner_text('#cases')
            assert page.input_value('input')==''
            assert not errors
            page.close()
            print('Passed',width,'seven scenarios, export and reader view')
        browser.close()
    finally:
        service.terminate()
        service.wait()
