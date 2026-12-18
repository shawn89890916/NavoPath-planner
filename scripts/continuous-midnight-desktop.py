"""Acceptance for a packaged NavoPath desktop build; never connects to an existing profile.
python scripts/continuous-midnight-desktop.py --exe <packaged executable>
Requires Python Playwright on the QA computer only; no application dependency.
"""
import argparse, datetime as dt, pathlib, subprocess, tempfile, time
from playwright.sync_api import sync_playwright

arg=argparse.ArgumentParser(description=__doc__)
arg.add_argument('--exe',type=pathlib.Path,required=True)
arg.add_argument('--hour',type=int,choices=[0,6,9],default=6)
args=arg.parse_args()
exe=args.exe.resolve(strict=True)
fixture='week07-synthetic'
fmt=lambda d: d.strftime('%Y-%m-%d')

def run(pw, profile, saved=None):
    # Only the random endpoint written by this newly created package/profile is used.
    cmd=[str(exe),f'--user-data-dir={profile}','--remote-debugging-port=0',
         '--remote-debugging-address=127.0.0.1','--disable-background-networking','--disable-gpu',
         '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--proxy-server=127.0.0.1:9']
    portfile=profile/'DevToolsActivePort'
    portfile.unlink(missing_ok=True)  # only this test's temporary directory
    proc=subprocess.Popen(cmd,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    try:
        end=time.monotonic()+60
        while not portfile.exists():
            assert proc.poll() is None, f'app exited: {proc.returncode}'
            if time.monotonic()>end: raise TimeoutError('Packaged app never opened its private debug port')
            time.sleep(.1)
        port=int(portfile.read_text().splitlines()[0])
        browser=pw.chromium.connect_over_cdp(f'http://127.0.0.1:{port}')
        ctx=browser.contexts[0]
        end=time.monotonic()+60
        while True:
            page=next((p for p in ctx.pages if p.url.startswith('file:') and '/app.asar/dist/index.html' in p.url.replace('\\','/')),None)
            if page: break
            if time.monotonic()>end: raise RuntimeError('No app.asar production window')
            time.sleep(.1)
        page.set_default_timeout(30000)
        page.wait_for_function('window.desktopApi?.isDesktop?.() === true')
        ctx.route('**/*',lambda r:r.abort() if r.request.url.startswith(('http:','https:')) else r.continue_())
        block=page.locator('.df-time-block[data-task-id]').filter(has_text='Week 07 synthetic midnight')
        read="""()=>JSON.parse(localStorage.getItem('navopath-local-workspace-data')).tasks.find(t=>t.id==='week07-synthetic').timelineRecords"""
        if saved is not None:
            # A new native process with the SAME temporary profile. No fixture re-seeding.
            records,expected=saved
            block.wait_for(state='attached')
            assert page.evaluate(read)==records,'cold restart changed persisted schedule'
            top=block.evaluate('e=>parseFloat(e.style.top)')
            assert abs(top-expected)<1,('cold restart',top,expected)
            print('PASS: separate packaged process retained the saved record and top',top,flush=True)
            return
        renderer_date=page.evaluate('''() => {const d=new Date();return [d.getFullYear(),d.getMonth()+1,d.getDate()]}''')
        day=dt.date(*renderer_date)
        day0,day1=fmt(day),fmt(day+dt.timedelta(days=1))
        stamp=day0+'T10:00:00Z'
        record=dict(id='week07-record',taskId=fixture,executionStatus='scheduled',scheduledDate=day0,scheduledStart='23:00',scheduledEnd='23:45',scheduledEndDate=day0,createdAt=stamp)
        task=dict(id=fixture,title='Week 07 synthetic midnight',notes='',goalId='',dueDate='',priority=None,category='personal',completed=False,estimatedMinutes=45,createdAt=stamp,updatedAt=stamp,timelineRecords=[record])
        data=dict(version=1,importedSeedVersion='local-workspace-v1',generatedAt=stamp,tasks=[task],projects=[],goals=[],notes=[],timeEntries=[],events=[],longTasks=[],taskLayouts={})
        prefs=dict(language='en',activeMode='execute',defaultTimelineView='daily',onboardingCompleted=True,onboarding={'status':'completed'},
                   dayStartTime=f'{args.hour:02d}:00',continuousCrossDayScroll=True,extensions={'autoCheckUpdates':False})
        page.evaluate('''([data,settings])=>{localStorage.setItem('navopath-local-workspace-data',JSON.stringify(data));localStorage.setItem('navopath-local-workspace-settings',JSON.stringify(settings));}''',[data,prefs])
        page.reload()
        block.wait_for(state='attached')
        block.evaluate("""e=>e.scrollIntoView({block:'center',behavior:'instant'})""")
        page.wait_for_timeout(450)
        get_top=lambda: block.evaluate('e=>parseFloat(e.style.top)')
        initial=get_top()
        hourpx=page.locator('.df-app').evaluate("e=>parseFloat(getComputedStyle(e).getPropertyValue('--timeline-hour-height'))")
        box=block.bounding_box()
        assert box and hourpx>0
        # Grab 15 minutes into the task. Its start should remain under the same relative grip.
        x=box['x']+box['width']*.50; y=box['y']+hourpx/4
        target_y=y+hourpx*1.25
        assert page.evaluate('([x,y])=>!!document.elementFromPoint(x,y)?.closest(".df-time-block")',[x,y]),'task not under cursor'
        page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+8,y,steps=2)
        outside=page.locator('.df-timeline-canvas').bounding_box()['x']-90
        assert outside>0, 'test needs a desktop width with a visible candidate area'
        page.mouse.move(outside,y,steps=7)
        page.mouse.move(x,target_y,steps=8)
        page.mouse.up()
        page.wait_for_function('('+read+')()[0].scheduledStart !== "23:00"')
        records=page.evaluate(read)
        result={k:records[0].get(k) for k in ('id','scheduledDate','scheduledStart','scheduledEndDate','scheduledEnd')}
        print('Native persisted:',result,'expected',day1,'00:15–01:00',flush=True)
        assert len(records)==1 and result['id']==record['id'] and result['scheduledDate']==day1 and result['scheduledStart']=='00:15' and (result['scheduledEndDate'] or result['scheduledDate'])==day1 and result['scheduledEnd']=='01:00', result
        expected=initial+1.25*hourpx
        for phase in ('after drop','after reload'):
            if phase=='after reload':page.reload();block.wait_for(state='attached')
            assert page.evaluate(read)==records,phase
            top=get_top()
            assert abs(top-expected)<1,(phase,top,expected)
        print('PASS: actual packaged desktop; out-and-back; next calendar date; same record and 45 minutes; saved and re-rendered top',expected,flush=True)
        # CDP's browser-close requests the app to quit; localStorage is flushed by Chromium.
        # The next process verifies disk state and can never pass by reading the old renderer.
        try:
            browser.new_browser_cdp_session().send('Browser.close')
        except Exception:
            pass  # completion can race transport disconnection
        try:
            proc.wait(timeout=8)
        except subprocess.TimeoutExpired:
            pass
        return records,expected
    finally:
        if proc.poll() is None:proc.terminate()
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill();proc.wait()

with tempfile.TemporaryDirectory(prefix='navopath-week07-',ignore_cleanup_errors=True) as tmp, sync_playwright() as pw:
    profile=pathlib.Path(tmp)
    (profile/'automatic-update-checks.json').write_text('{"skipAutomaticUpdateChecks":true}')
    saved=run(pw,profile)
    run(pw,profile,saved)
