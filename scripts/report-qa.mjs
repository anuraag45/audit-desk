import { chromium, firefox } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const url = new URL(process.argv[2]);
mkdirSync('qa-results', { recursive: true });
for (const engine of [chromium, firefox]) {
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
          const stop = page.locator('button[aria-expanded=false]').first();
          const panel = await stop.getAttribute('aria-controls');
          await stop.click();
          assert(await page.locator('[id="'+panel+'"]').isVisible());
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
