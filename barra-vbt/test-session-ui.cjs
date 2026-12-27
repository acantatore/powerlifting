/* Pruebas de interfaz en Chromium con IndexedDB real. Requiere Playwright.
   CHROME_PATH permite usar un Chromium ya instalado. */
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {chromium} = require('playwright');

async function run() {
  const server = createServer((req, res) => {
    const name = req.url.split('?')[0].slice(1) || 'index.html';
    if (!/^(?:embed\/)?[a-z0-9.-]+\.(js|css|html)$/.test(name)) return res.writeHead(404).end();
    const mime = {js:'text/javascript', css:'text/css', html:'text/html'}[name.split('.').at(-1)];
    res.setHeader('Content-Type', mime + '; charset=utf-8');
    res.end(readFileSync(join(__dirname, name)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({executablePath: process.env.CHROME_PATH,
      args:['--disable-gpu', '--disable-dev-shm-usage']});
    const page = await browser.newPage({timezoneId:'America/Argentina/Buenos_Aires',
      serviceWorkers:'block', viewport:{width:375, height:800}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      if (!localStorage.length) localStorage.setItem('barra.2.Sentadilla',
        JSON.stringify({entries:[{kg:120, best:0.72, date:'23/04/2024'}]}));
    });
    const click = selector => page.locator(selector).first().click();
    const ready = () => page.waitForFunction(() => sessionsReady && !sessionBusy && !saveBusy);
    const snapshot = () => page.evaluate(async () => {
      const adapter = await BARRA_IDB.open();
      const doc = await BARRA_SESSIONS.createStore(adapter).exportAll();
      return {...doc, profile:JSON.parse(localStorage.getItem('barra.2.Sentadilla')).entries};
    });
    const start = async (title, selector = '#newSession') => {
      await click(selector);
      await page.fill('#sessionTitle', title);
      await page.fill('#sessionStart','2024-04-23T18:30');
      await page.fill('#sessionNotes','Bloque de fuerza');
      await click('#btnNewSession');
      await ready();
    };
    // La entrada de video es sintética. Los controles, el guardado y las
    // lecturas posteriores usan el mismo DOM y el adaptador real de la app.
    const review = async (exercise, variation, kg, count) => {
      await page.evaluate(({exercise, kg, count}) => {
        lift = exercise;
        loadProfile();
        reps = Array.from({length:count}, (_, i) =>
          ({mean:0.5-i*0.05, peak:0.65, t:1.2+i, dist:0.4, duration:0.8}));
        all = reps.slice();
        $('kg').value = kg;
        $('goal').value = '0.47';
        $('rm').value = '230';
        $('out').hidden = false;
        showMetrics(metrics(reps, configValues()));
      }, {exercise, kg, count});
      await page.selectOption('#variation', variation);
    };
    const save = async () => {await click('#saveSet'); await ready()};
    const action = async act => {await click('[data-act="'+act+'"]'); await ready()};
    const confirm = accept => page.once('dialog', dialog => accept ? dialog.accept() : dialog.dismiss());

    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await ready();
    assert.equal(await page.inputValue('#language'), 'en');
    assert.equal(await page.innerText('h1'), 'Bar speed');
    await click('#openSettings');
    await page.selectOption('#language','es');
    await page.reload(); await ready();
    assert.equal(await page.inputValue('#language'), 'es');
    await start('Día <1>');
    await click('#newSession');
    await click('#btnResume');
    await ready();
    assert.equal((await snapshot()).sessions.length, 1);
    for (let i=0; i<3; i++) {
      await review('Sentadilla', 'pausa', 190, 2);
      await page.fill('#setNotes','Pausa de dos segundos');
      await save();
    }
    for (let i=0; i<3; i++) {
      await review('Banca', 'spoto', 100, 3);
      await save();
    }
    const doc = await snapshot();
    assert.equal(doc.session.localDate, '2024-04-23');
    assert.equal(doc.session.title,'Día <1>');
    assert.equal(doc.session.notes,'Bloque de fuerza');
    assert.equal(doc.blocks.length,2);
    assert.equal(doc.reps.length,15);
    assert.equal(doc.profile.length,4); // Tres series + un resumen histórico
    assert.equal(doc.sets.filter(s=>s.notes==='Pausa de dos segundos').length,3);
    await page.reload(); await ready();
    assert.match(await page.innerText('#sessionClock'), /\d+:\d+:\d+ · 6 series/);
    await click('#histSessions'); await ready();
    const totals = () => page.locator('.sessionTotals').first().innerText();
    assert.match(await totals(), /2 bloques · 6 series · 15 reps · 2040,00 kg/);
    await click('#sessionHistory details details summary');
    await action('toggleRep');
    assert.match(await totals(), /14 reps · 1850,00 kg/);
    await action('toggleRep');
    assert.match(await totals(), /15 reps · 2040,00 kg/);
    await click('[data-act=edit]');
    await page.fill('#editLoad','195');
    await page.fill('#editRpe','8.5');
    await page.fill('#editNotes','Técnica pareja');
    await click('#setDialog .primary'); await ready();
    const edited=await snapshot();
    const set=edited.sets.find(s=>s.notes==='Técnica pareja');
    assert.equal(set.rpe,8.5);
    assert.equal(set.loadKg,195);
    assert.deepEqual(edited.reps, doc.reps);
    assert.equal(edited.profile.find(e=>e.revId===set.id).rpe,8.5);
    await click('[data-act=editSession]');
    await page.fill('#sessionNotes','Revisada');
    await click('#btnNewSession'); await ready();
    assert.equal((await snapshot()).session.notes,'Revisada');
    await click('[data-act=edit]');
    await page.fill('#editRpe','');
    await click('#setDialog .primary'); await ready();
    assert.equal((await snapshot()).profile.find(e=>e.revId===set.id).rpe,null);
    await review('Sentadilla','pausa',190,1);
    await page.selectOption('#blockChoice','replace:'+set.id);
    confirm(false); await save();
    assert.equal((await snapshot()).sets.find(s=>s.id===set.id).loadKg,195);
    // Tras confirmar IndexedDB, interrumpir justo la escritura del perfil.
    // Al reiniciar, el mismo reemplazo se recupera sin duplicar la serie.
    await page.evaluate(() => {
      const write=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key, value){
        if(key==='barra.2.Sentadilla') throw new DOMException('Cuota','QuotaExceededError');
        return write.call(this,key,value);
      };
    });
    confirm(true); await save();
    assert.match(await page.innerText('#saved'), /pendiente/);
    await page.reload(); await ready();
    assert.equal(await page.locator('#pendingReviews button').count(),0);
    const replaced=await snapshot();
    assert.equal(replaced.sets.length,7); // Seis series + un resumen
    assert.equal(replaced.reps.length,14);
    assert.equal(replaced.profile.filter(e=>e.revId===set.id).length,1);
    assert.equal(replaced.profile.find(e=>e.revId===set.id).kg,190);
    await review('Sentadilla','pausa',185,1);
    await page.selectOption('#blockChoice','new');
    await page.selectOption('#setDestination','session');
    await save();
    const extra=await snapshot();
    assert.equal(extra.blocks.length,3);
    assert.equal(extra.profile.length,4);
    await review('Sentadilla','pausa',175,1);
    await page.selectOption('#setDestination','profile');
    await save();
    assert.equal((await snapshot()).profile.length,5);
    assert.equal((await snapshot()).sets.length,8);
    await click('#finishSession'); await ready();
    await start('Día 2','#startFromResults');
    await review('Sentadilla','pausa',190,2); await save();
    await page.reload(); await ready();
    await click('#histSessions'); await ready();
    assert.equal((await snapshot()).sessions.length,2);
    await page.selectOption('#filterLift','Banca');
    await page.selectOption('#filterVariation','spoto');
    await page.fill('#filterFrom','2024-04-23');
    await page.fill('#filterTo','2024-04-23');
    await click('#sessionFilters button'); await ready();
    assert.equal(await page.locator('.sessionTotals').count(),1);
    await click('#clearFilters'); await ready();
    assert.equal(await page.locator('.sessionTotals').count(),2);
    const current=page.locator('#sessionHistory > li > details').filter({hasText:'Día 2'});
    if (!await current.evaluate(el=>el.open)) await current.locator('summary').first().click();
    await click('[data-act=compare]:visible');
    await click('#compareDialog .primary'); await ready();
    assert.match(await page.innerText('#sessionCompare'),/cambio de mejor media 0,00 m\/s/);
    assert.match(await page.innerText('#sessionCompare'),/Banca · spoto/);
    await click('#openSettings');
    await page.selectOption('#language','en');
    await click('#closeSettings');
    assert.match(await page.innerText('#sessionCompare'), /change in best mean 0\.00 m\/s · change in volume -570\.00 kg/);
    await click('#openSettings');
    await page.selectOption('#language','es');
    await click('#closeSettings');
    await page.locator('#sessionHistory details > summary').filter({hasText:'Sin asignar'}).click();
    await page.selectOption('select[aria-label="Variación para este resumen"]','box');
    await action('assign');
    const assigned=await snapshot();
    const historical=assigned.sets.find(s=>s.analysisStatus==='legacy');
    assert.equal(historical.sessionId,assigned.sessions.find(s=>s.title==='Día 2').id);
    assert.equal(assigned.reps.filter(r=>r.setId===historical.id).length,0);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth),true);
    assert.equal(historical.variation,'box');
    await current.locator('details summary').first().click();
    const remove=current.locator('[data-act=deleteSet]').first();
    confirm(false); await remove.click(); await ready();
    assert.deepEqual(await snapshot(),assigned);
    confirm(true); await remove.click(); await ready();
    const after=await snapshot();
    assert.equal(after.sets.length,assigned.sets.length-1);
    assert.equal(after.profile.length,assigned.profile.length-1);
    assert.equal(after.reps.length,assigned.reps.length-2);
    const removeSession=current.locator('[data-act=delete]');
    confirm(false); await removeSession.click(); await ready();
    assert.deepEqual(await snapshot(),after);
    confirm(true); await removeSession.click(); await ready();
    const remaining=await snapshot();
    assert.equal(remaining.sessions.length,1);
    assert.equal(remaining.profile.some(e=>e.revId===historical.id),false);
    assert.equal(remaining.profile.some(e=>e.kg===175),true); // Solo perfil
    assert.equal(remaining.sets.some(s=>s.sessionId===historical.sessionId),false);
    // Translate the iframe independently, then configure a lift by protocol ID.
    await page.addInitScript(() => {
      window.BARRA_EMBED_CONFIG = {allowedOrigins:[location.origin]};
    });
    await page.goto(new URL('/embed/index.html',page.url()).href);
    await page.waitForFunction(() => typeof window.BARRA_EMBED_REAPPLY === 'function');
    await page.selectOption('#language','en');
    await page.evaluate(() => window.postMessage({
      type:'init', version:1, instanceId:'lang', requestId:'init',
      settings:{lift:'deadlift',loadKg:180}
    }, location.origin));
    await page.waitForFunction(() => $('e-lift').value === 'deadlift');
    assert.equal(await page.innerText('#tabs .sel'),'Deadlift');
    assert.equal(await page.inputValue('#kg'),'180');
    await page.selectOption('#language','es');
    assert.equal(await page.innerText('#tabs .sel'),'Peso muerto');
    assert.equal(await page.inputValue('#e-lift'),'deadlift');
    assert.equal(await page.inputValue('#kg'),'180');
    await page.reload();
    await page.waitForFunction(() => typeof window.BARRA_EMBED_REAPPLY === 'function');
    assert.equal(await page.inputValue('#language'),'en');
    assert.deepEqual(errors,[]);
    console.log('ok - sesiones, perfil, historial y edición en Chromium con IndexedDB');
  } finally {
    if(browser) await browser.close();
    server.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});
