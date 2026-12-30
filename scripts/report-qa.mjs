import { chromium, firefox, webkit } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const url = new URL(process.argv[2]);
mkdirSync('qa-results', { recursive: true });
// QA_ENGINES=chromium limits the run (for machines where Firefox or WebKit cannot start).
const wanted = (process.env.QA_ENGINES ?? 'chromium,firefox,webkit').split(',');
for (const engine of [chromium, firefox, webkit].filter((e) => wanted.includes(e.name()))) {
  const browser = await engine.launch();
  try {
    for (const width of [360, 1280]) {
      for (const js of [false, true]) {
        const context = await browser.newContext({
          viewport: { width, height: 800 }, hasTouch: width === 360,
          javaScriptEnabled: js, reducedMotion: 'reduce'
        });
        const page = await context.newPage();
        const response = await page.goto(url.href);
        assert.equal(response.status(), 200);
        assert.match(response.headers()['x-robots-tag'], /noindex/);
        await page.locator('article h1').waitFor({timeout:5000});
        assert(await page.locator('#findings-heading').isVisible());
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const name = engine.name()+'-'+width+(js ? '' : '-nojs');
        if (!js) {
          assert.equal(await page.locator('article [role=region]:visible').count(),4);
          assert.equal(await page.locator('article form:visible').count(),0);
          if (await page.locator('.print-fixes').count()) assert(await page.locator('.print-fixes').isVisible());
        } else {
          const {violations} = await new AxeBuilder({page}).analyze();
          if (violations.length) {
            console.error(name, violations.map(v=>v.id));
            process.exitCode=1;
          }
          const stops = page.getByRole('button', {name:/^Step [1-4]:/});
          assert.equal(await stops.count(), 4);
          for (const stop of await stops.all()) {
            const panel = await stop.getAttribute('aria-controls');
            if (await stop.getAttribute('aria-expanded') === 'true') await stop.press('Enter');
            await stop.press('Enter');
            await page.waitForSelector('[id="'+panel+'"]:visible', {timeout:5000});
            assert.equal(await stop.getAttribute('aria-expanded'), 'true');
          }
          const plan = page.getByRole('region', {name:'Your fix plan'});
          const fix = plan.getByRole('checkbox').first();
          if (await fix.count()) {
            const empty = plan.getByText('Nothing selected', {exact:true});
            await empty.waitFor();
            await fix.press('Space');
            await empty.waitFor({state:'hidden'});
            assert(await fix.isChecked());
            await fix.press('Space');
            await empty.waitFor();
            for (const name of ['Your name','Email']) {
              assert(await plan.getByRole('textbox', {name, exact:true}).isVisible());
            }
          }
          const slider = page.getByRole('slider');
          if (await slider.count()) {
            await slider.press('Home');
            assert.equal(await slider.getAttribute('aria-valuenow'),'0');
            await slider.press('End');
            assert.equal(await slider.getAttribute('aria-valuenow'),'100');
            if (width===360 && engine===chromium) {
              const session = await context.newCDPSession(page);
              await slider.press('PageDown');
              await slider.press('PageDown');
              const knob = slider.locator('span.sticky');
              await knob.evaluate(el => el.scrollIntoView({block:'center'}));
              const box = await knob.boundingBox();
              const x = Math.min(width-2,box.x+box.width/2);
              const y = box.y+box.height/2;
              assert(await page.evaluate(({x,y}) => !!document.elementFromPoint(x,y)?.closest('[role=slider]'), {x,y}));
              for (const [type,offset] of [['touchStart',0],['touchMove',-100],['touchEnd',0]]) {
                await session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:x+offset,y}]});
              }
              await page.waitForFunction(()=>Number(document.querySelector('[role=slider]').getAttribute('aria-valuenow'))<45, undefined, {timeout:5000});
              console.log('Emulated touch drag verified');
            }
          } else console.log(name,'no divider to test');
          await page.reload();
        }
        await page.screenshot({path:'qa-results/'+name+'.png',fullPage:true});
        if (js && width===1280 && engine===chromium) await page.pdf({path:'qa-results/report.pdf',format:'A4'});
        console.log(name,'layout OK');
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
