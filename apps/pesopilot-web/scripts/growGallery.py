from playwright.sync_api import sync_playwright
from pathlib import Path
import os
out=Path(os.getenv("GROW_SHOTS","/tmp/shots"))
out.mkdir(parents=True,exist_ok=True)
pw=sync_playwright().start()
b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
p=b.new_page(viewport={'width':390,'height':844})
p.set_default_timeout(4000)
p.on('pageerror',lambda e: print('ERROR',e))
p.on('console',lambda e: print(e.text[:180]) if e.type=='error' else None)
p.goto('http://127.0.0.1:5173/savings',wait_until='domcontentloaded')
p.wait_for_timeout(2100)
body=lambda:p.locator('body').inner_text()
print(body()[:600])
p.set_default_timeout(15000)
def click(text):
 p.get_by_text(text,exact=True).first.click()
 p.wait_for_timeout(220)
click('Just start tracking')
p.get_by_text('Your challenges',exact=True).wait_for()
print(body()[:650])
def size(w):
 p.set_viewport_size({'width':w,'height':900 if w>430 else 844})
 p.wait_for_timeout(180)
def shot(name):
 p.wait_for_timeout(230)
 widths=p.evaluate("()=>[document.documentElement,...document.querySelectorAll('dialog[open],.grow-ui .inside,.grow-ui .grid-steps')].map(e=>e.scrollWidth-e.clientWidth)")
 print(name,widths,flush=True)
 assert not any(widths), (name,widths)
 p.screenshot(path=out/(name+'.png'))
def dlg(t):
 p.locator('dialog').get_by_text(t,exact=True).first.click()
 p.wait_for_timeout(270)
def close():
 p.get_by_label('Close Grow').click()
 p.wait_for_timeout(180)
shot('01 Empty savings')
click('Explore →')
shot('02 Challenge library')
dlg('365-Day Peso')
shot('03 Customize')
dlg('Review your plan')
shot('04 Monthly preview')
dlg('Start challenge')
shot('05 Daily challenge')
assert p.locator('dialog .grid-steps button').count()<=31
p.locator('dialog select:not([name])').first.select_option(index=1)
assert p.locator('dialog .grid-steps button').count()>0
p.locator('dialog select:not([name])').first.select_option(index=0)
dlg('Record contribution')
shot('06 Contribution')
p.get_by_label('Actual amount').fill('0.50')
dlg('Confirm savings')
p.get_by_text('Savings recorded.',exact=False).wait_for()
shot('07 Partial savings')
dlg('Challenge details and settings')
dlg('Pause')
shot('08 Paused')
close()
p.evaluate("""async()=>{
const {db}=await import('/src/lib/db/dexie.js')
const {defaults}=await import('/src/features/grow/engine.js')
const {start,record,snapshot,revise}=await import('/src/features/grow/service.js')
const {horizonService}=await import('/src/features/horizon/services/horizonService.js')
const {today}=await snapshot()
await db.savings.bulkAdd(Array.from({length:400},(_,i)=>({source:'General Savings',amount:12,date:today,note:'Weekly reserve '+(i+1)})))
for(const type of ['envelope','bingo','target','fixed']){
const plan=await start({...defaults(type),purpose:'Rainy day fund',...(type==='fixed'?{count:1}:{})})
for(const slot of (type==='bingo'?['1','2','3']:['1'])){
const v=(await snapshot()).plans.find(r=>r.id===plan.id)
await record(v,{date:today,slot,amount:type==='target'?'7500':'100',request:crypto.randomUUID()})
}
}
await horizonService.confirmFunds({date:today,amount:'12781'})
}""")
p.reload(wait_until='domcontentloaded')
p.get_by_text('Your challenges',exact=True).wait_for()
shot('09 Multiple active')
def detail(name):
 p.get_by_text('View all challenges',exact=False).first.click()
 p.locator('dialog article').filter(has_text=name).get_by_text('View challenge').click()
 p.wait_for_timeout(250)
def board():
 p.locator('dialog .grid-steps').scroll_into_view_if_needed()
 p.locator('dialog').evaluate("el=>el.scrollTop=el.scrollHeight")
for name,title in [('100 Envelope','10 Envelopes'),('Savings Bingo','11 Bingo'),('Custom Target','12 Adaptive target'),('Fixed Savings','13 Completed history')]:
 detail(name)
 if name in ['100 Envelope','Savings Bingo']:board()
 shot(title)
 if name=='Savings Bingo':
  for w in [320,360,390,430,768,1440]:
   size(w);board();shot('Board '+str(w))
  size(390)
 close()
size(1440)
p.evaluate('window.scrollTo(0,0)')
shot('14 Desktop')
size(360)
p.get_by_text('Savings Records',exact=True).last.scroll_into_view_if_needed()
p.evaluate("()=>{for (const e of document.querySelectorAll('main,main *'))if(getComputedStyle(e).overflowY==='auto'&&e.scrollHeight>e.clientHeight)e.scrollTop=e.scrollHeight}")
shot('15 Busy ledger')
size(320)
for name in ['30-Day Starter','Reverse 365-Day','52-Week Savings','Fixed Savings','Payday Savings','Percentage of Income','Spare Change','No-Spend','100 Envelope','Savings Bingo','Custom Target']:
 click('Explore →')
 dlg(name)
 if name=='Savings Bingo':
  p.get_by_label('Board size').select_option('5')
  p.get_by_label('Challenge name').fill('X'*80)
 dlg('Review your plan')
 dlg('Start challenge')
 p.get_by_text('Your challenge is ready.',exact=True).wait_for()
 print('Started',name)
 if name=='Savings Bingo':
  board()
  assert p.locator('dialog .grid-steps button').count()==25
  shot('16 Large board')
 if name=='No-Spend':
  p.locator('dialog').get_by_text('Check in ·',exact=False).first.click()
  p.get_by_text('Challenge updated.',exact=True).wait_for()
 if name=='100 Envelope':
  dlg('Record contribution')
  p.get_by_label('How to record').select_option(index=1)
  dlg('Confirm link')
  p.get_by_text('Savings recorded.',exact=False).wait_for()
 close()
p.context.set_offline(True)
click('Explore →')
p.keyboard.press('Escape')
p.locator('dialog').wait_for(state='hidden')
print('PASS offline dialog and all templates')
b.close()
