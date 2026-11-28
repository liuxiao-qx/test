// Run with node browser-test.cjs from the checkout.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const { createHash } = require('node:crypto');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

async function main() {
  // Keep run artifacts together so read-only QA can verify them later.
  const base = process.env.BROWSER_TEST_OUTPUT || os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  const out = fs.mkdtempSync(path.join(base, 'printshop-ui-'));
  const report = {navigation: [], categories: [], keyboard: [], resize: [], network: []};
  const server = http.createServer((req, res) => {
    const file = new URL(req.url, 'http://localhost').pathname.slice(1);
    if (!/^(index\.html|assets\/styles\.css|assets\/images\/[a-z]+\.svg)$/.test(file) || !fs.existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    const mime = {'.svg':'image/svg+xml','.html':'text/html; charset=utf-8','.css':'text/css'};
    res.writeHead(200, {'Content-Type':mime[path.extname(file)], 'Cache-Control':'no-store'});
    fs.createReadStream(file).pipe(res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'printshop-chrome-'));
  const chrome = spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless','--disable-background-networking','--no-first-run','--user-data-dir='+profile,'--remote-debugging-pipe'],
    {stdio:['ignore','ignore','inherit','pipe','pipe']});
  let sessionId, seq = 0, buffer = '';
  const pending = new Map();
  chrome.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) >= 0) {
      const msg = JSON.parse(buffer.slice(0,end));
      buffer = buffer.slice(end+1);
      pending.get(msg.id)?.(msg);
    }
  });
  function call(method, params = {}) {
    const id = ++seq;
    return new Promise((resolve,reject) => {
      const timer = setTimeout(()=>reject(Error('Timeout: '+method)),12000);
      pending.set(id, msg => {
        clearTimeout(timer);
        pending.delete(id);
        if (msg.error) reject(Error(msg.error.message));
        else resolve(msg.result);
      });
      chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
    });
  }
  async function run(expression) {
    const r = await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception.description);
    return r.result.value;
  }
  async function ready(address) {
    for(let i=0;i<100;i++){
      if(await run('document.readyState==="complete" && location.href==='+JSON.stringify(address))) return;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    throw Error('Page did not load: '+address);
  }
  async function visit(address) {
    await call('Page.navigate',{url:address});
    await ready(address);
  }
  async function target(hash) {
    assert.equal(await run('location.hash'),hash);
    assert(await run(`(() => {
      const el=document.querySelector(location.hash);
      const nodes=[el.matches('section')?el.querySelector('h2'):el];
      if(el.matches('h3')) nodes.push(el.parentElement.querySelector('article'));
      return nodes.every(n=>{const r=n.getBoundingClientRect();return r.top>=-1 && r.bottom<=innerHeight+1});
    })()`),hash);
  }
  const catalog = [
    ['潮汐 · 艺术微喷版画', '¥129'], ['月湾 · 艺术微喷版画', '¥129'],
    ['叠岭 · 艺术微喷版画', '¥159'], ['雾山 · 艺术微喷版画', '¥159']
  ];
  async function observeCards(id, hash) {
    const expected = hash === '#coast' ? catalog.slice(0, 2)
      : hash === '#hills' ? catalog.slice(2) : catalog;
    const selector = expected === catalog ? 'main article' : hash + ' + .grid article';
    const actual = await run(`Array.from(document.querySelectorAll(${JSON.stringify(selector)}), card =>
      [card.querySelector('h4').innerText, card.querySelector('p').innerText])`);
    assert.deepEqual(actual, expected, id);
    return {id, expected, names:actual.map(row => row[0]), prices:actual.map(row => row[1])};
  }
  async function shot(name) {
    fs.writeFileSync(path.join(out,name+'.png'),Buffer.from((await call('Page.captureScreenshot')).data,'base64'));
  }
  try {
    const {targetId} = await call('Target.createTarget',{url:'about:blank'});
    sessionId = (await call('Target.attachToTarget',{targetId,flatten:true})).sessionId;
    for(const width of [1440,681,680,451,450,390]) {
      const height = width===390?844:900;
      await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width===390});
      await visit('about:blank');
      await visit(url);
      const layout = await run(`({
        width:innerWidth,scroll:document.documentElement.scrollWidth,
        hero:getComputedStyle(document.querySelector('.hero')).gridTemplateColumns.split(' ').length,
        grid:getComputedStyle(document.querySelector('.grid')).gridTemplateColumns.split(' ').length
      })`);
      assert.equal(layout.width,width);
      assert.equal(layout.scroll,width);
      assert.equal(layout.hero,width<=680?1:2);
      assert.equal(layout.grid,width<=450?1:2);
      report.resize.push(layout);
      if (![1440,390].includes(width)) continue;
      assert.equal(await run('innerHeight'), height);
      (report.homepage ||= []).push({width,height,...await observeCards('homepage','')});
      await run('Promise.all([...document.images].map(img => img.decode())).then(() => true)');
      const {cssContentSize: size} = await call('Page.getLayoutMetrics');
      const full = await call('Page.captureScreenshot', {captureBeyondViewport:true,
        clip:{x:0,y:0,width:size.width,height:size.height,scale:1}});
      fs.writeFileSync(path.join(out,width+'-full.png'), Buffer.from(full.data,'base64'));
      await shot(width+'-home');
      for (const [selector,hash] of [['.button','#products'],['header a[href="#categories"]','#categories'],['header a[href="#products"]','#products'],['a[href="#coast"]','#coast'],['a[href="#hills"]','#hills']]) {
        await visit('about:blank');
        await visit(url);
        const point = await run(`(() => {
          const a=document.querySelector(${JSON.stringify(selector)});a.scrollIntoView({block:'center'});
          const r=a.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
        })()`);
        for (const type of ['mousePressed','mouseReleased']) await call('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
        await target(hash);
        const fields = selector.startsWith('header') ? {} :
          await observeCards(hash === '#products' ? 'browse-products' : 'click-'+hash.slice(1), hash);
        report.navigation.push({width,height,selector,hash,...fields});
      }
      await shot(width+'-hills');
      for(const hash of ['#coast','#hills']){
        await visit('about:blank');
        await visit(url+hash);
        await target(hash);
        const directCards = await observeCards('direct-'+hash.slice(1), hash);
        const start=await run('performance.timeOrigin');
        await call('Page.reload',{ignoreCache:true});
        for(let i=0;i<100 && await run('performance.timeOrigin')===start;i++) await new Promise(resolve=>setTimeout(resolve,50));
        assert.notEqual(await run('performance.timeOrigin'),start);
        await ready(url+hash);
        await target(hash);
        const reloadCards = await observeCards('reload-'+hash.slice(1), hash);
        report.categories.push({width,height,hash,direct:true,reload:true,directCards,reloadCards});
        await run('scrollTo(0,document.body.scrollHeight)');
        const images=await run(`Promise.all([...document.images].map(async i=>{
          await i.decode();return {src:i.getAttribute('src'),status:performance.getEntriesByName(i.currentSrc).at(-1)?.responseStatus,width:i.naturalWidth};
        }))`);
        assert.equal(images.length,5);
        assert(images.every(i=>i.status===200 && i.width>0));
        report.network.push({width,hash,images});
      }
      await visit('about:blank');
      await visit(url);
      for(let i=0;i<4;i++){
        for(const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
        assert(await run('document.activeElement.matches("a:focus-visible") && getComputedStyle(document.activeElement).outlineStyle!=="none"'));
      }
      assert(await run('document.activeElement.matches(".button")'));
      for(const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
      await target('#products');
      report.keyboard.push({width,tabs:4,enter:'#products'});
      for (const selector of ['header a[href="#categories"]','header a[href="#products"]','a[href="#coast"]','a[href="#hills"]']) {
        await visit('about:blank');
        await visit(url);
        let tabs=0;
        while (tabs<20 && !(await run('document.activeElement.matches('+JSON.stringify(selector)+')'))) {
          for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
          tabs++;
        }
        assert(await run('document.activeElement.matches('+JSON.stringify(selector)+')'));
        assert(await run('document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineStyle!=="none"'));
        const hash=await run('document.activeElement.hash');
        for (const type of ['keyDown','keyUp']) await call('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
        await target(hash);
        report.keyboard.push({width,tabs,selector,enter:hash});
      }
    }
    const files = ['index.html', 'assets/styles.css', 'browser-test.cjs',
      ...fs.readdirSync('assets/images').map(name => 'assets/images/' + name)];
    const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const sources = Object.fromEntries(files.map(file => [file, sha256(file)]));
    const screenshots = Object.fromEntries(fs.readdirSync(out)
      .filter(name => name.endsWith('.png')).map(name => [name, sha256(path.join(out, name))]));
    const result = {entry:'index.html', sources, screenshots, browserTest:report};
    fs.writeFileSync(path.join(out,'results.json'), JSON.stringify(result,null,2));
    console.log(JSON.stringify(result));
    console.log('Passed Q5–Q9. Evidence:',out);
  } finally {
    chrome.kill();
    server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});
