const {test} = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

test('frontend session, request scope and revalidation regressions', async t => {
  const {createServer} = await import('../../frontend/node_modules/vite/dist/node/index.js');
  const vite = await createServer({root: path.resolve('frontend'), configFile: false, server: {middlewareMode: true}, appType: 'custom'});
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lr6-session-test-'));
  const original = {...process.env};
  const secret = crypto.randomBytes(32);
  Object.assign(process.env, {FRONTEND_SESSION_SECRET: secret.toString('base64'), FRONTEND_SESSION_DIR: directory});
  delete process.env.TRUSTED_EDGE_HOST;
  let meCalls = 0, rotations = 0, revocations = 0, version = 1, reads = 0;
  let lastHeaders, release;
  let refreshFailure = 0;
  const java = http.createServer(async (req, res) => {
    lastHeaders = req.headers;
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/auth/csrf') return res.end('{"token":"csrf"}');
    if (req.url === '/api/auth/me') { meCalls++; return res.end('{"id":1,"username":"reader","email":"reader@example.org","role":"USER"}'); }
    if (req.url === '/api/auth/logout') { revocations++; res.statusCode = 204; return res.end(); }
    if (req.url === '/api/auth/login' || req.url === '/api/auth/refresh') {
      if (req.url.endsWith('/refresh') && refreshFailure) {
        if (refreshFailure === -1) return req.socket.destroy();
        res.statusCode=refreshFailure;return res.end('{"error":"Refresh rejected"}');
      }
      rotations++; res.setHeader('Set-Cookie', '__Secure-lr6_refresh=refresh-'+rotations+'; HttpOnly; Secure; Path=/api/auth');
      return res.end(JSON.stringify({accessToken: 'access-'+rotations, expiresIn: 3, refreshExpiresIn: 60, user: {id:1,username:'reader',email:'reader@example.org',role:'USER'}}));
    }
    if (req.url.startsWith('/api/students')) {
      reads++; const current = version, tag = '"'+current+'"';
      if (release) { const pending = release; release = undefined; await pending; }
      res.setHeader('ETag', tag);
      if (req.headers['if-none-match'] === tag) { res.statusCode = 304; return res.end(); }
      return res.end(JSON.stringify({version: current}));
    }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(resolve => java.listen(0, '127.0.0.1', resolve));
  process.env.JAVA_API_URL = 'http://127.0.0.1:'+java.address().port;
  const {createEvent} = await vite.ssrLoadModule('h3');
  const sessions = await vite.ssrLoadModule('/src/server/utils/session.ts');
  const students = await vite.ssrLoadModule('/src/server/utils/students.ts');
  const transport = await vite.ssrLoadModule('/src/server/utils/transport.ts');
  const event = (headers = {}) => {
    const req = new http.IncomingMessage(new net.Socket()); req.method = 'GET'; req.url='/'; req.headers = {host:'localhost',...headers};
    return createEvent(req, new http.ServerResponse(req));
  };
  const decode = async name => {
    const [iv, tag, body] = JSON.parse(await fs.readFile(path.join(directory,name),'utf8'));
    const cipher=crypto.createDecipheriv('aes-256-gcm',secret,Buffer.from(iv,'base64'));cipher.setAuthTag(Buffer.from(tag,'base64'));
    return JSON.parse(Buffer.concat([cipher.update(Buffer.from(body,'base64')),cipher.final()]).toString());
  };
  let id;
  const authEvent=(action,cookie)=>{const e=event(cookie?{cookie:'__Host-lr6_session='+cookie}:{});e.node.req.method='POST';e.node.req.url='/api/auth/'+action;return e;};
  const cookies=e=>{const value=e.node.res.getHeader('set-cookie');return Array.isArray(value)?value:value?[value]:[];};
  const newLogin=async()=>{const e=authEvent('login');await sessions.sessionTask(e,true,s=>sessions.login(e,s,{}));return cookies(e).find(c=>c.startsWith('__Host-lr6_session=')).split(';')[0].split('=')[1];};
  try {
    await t.test('one identity call per SSR context, including internal fetch context', async () => {
      const e=event(); const session={id:'a'.repeat(64),access:'access',accessUntil:Date.now()+10000,until:Date.now()+60000};
      const context=await transport.requestContext(e);
      const internal=event();internal.context.lr6=context;
      const before=meCalls;
      const users=await Promise.all([sessions.identity(e,session),sessions.identity(internal,session)]);
      assert.equal(meCalls-before,1);assert.equal(users[0].id,users[1].id);
    });
    await t.test('untrusted forwarded IP is not signed as a client address', async () => {
      await transport.java(event({'x-forwarded-for':'203.0.113.99'}),'/api/auth/csrf');
      assert.equal(lastHeaders['x-lr6-client-ip'],'127.0.0.1');
      assert.match(lastHeaders['x-lr6-signature'],/^[a-f0-9]{64}$/);
      process.env.TRUSTED_EDGE_HOST='localhost';
      await transport.java(event({'x-forwarded-for':'203.0.113.99'}),'/api/auth/csrf');
      assert.equal(lastHeaders['x-lr6-client-ip'],'203.0.113.99');
      delete process.env.TRUSTED_EDGE_HOST;
    });
    await t.test('refresh only in encrypted vault, access only in memory; cookie lifetime matches vault', async () => {
      const e=event();await sessions.sessionTask(e,true,s=>sessions.login(e,s,{username:'reader',password:'password'}));
      const value=e.node.res.getHeader('set-cookie');const cookies=Array.isArray(value)?value:[value];
      const root=cookies.find(value=>value.startsWith('__Host-lr6_session='));
      assert.ok(root);assert.ok(cookies.every(value=>!value.startsWith('__Secure-lr6_refresh=')));
      id=root.split(';')[0].split('=')[1];
      const files=await fs.readdir(directory);assert.deepEqual(files,[id+'.json']);
      const record=await decode(files[0]);assert.equal(record.refresh,'refresh-1');
      assert.equal(record.access,undefined);assert.equal(record.user,undefined);
      const age=Number(root.match(/Max-Age=(\d+)/)[1]);assert.ok(Math.abs(age-(record.until-Date.now())/1000)<2);
      const e2=event({cookie:'__Host-lr6_session='+id});
      await sessions.sessionTask(e2,false,s=>sessions.rotate(e2,s));
      assert.equal((await decode(id+'.json')).refresh,'refresh-2');
      assert.equal(e2.node.res.getHeader('set-cookie'),undefined);
      assert.ok((await decode(id+'.json')).until<=record.until);
    });
    await t.test('CSRF is bound to the opaque session and logout removes its file', async () => {
      const e=event();const s={id,until:Date.now()+60000};const token=sessions.csrf(e,s);
      const request=event({cookie:'__Secure-lr6_csrf='+token,'x-xsrf-token':token});
      sessions.checkCsrf(request,s);
      assert.throws(()=>sessions.checkCsrf(request,{...s,id:'b'.repeat(64)}),/CSRF/);
      const out=event({cookie:'__Host-lr6_session='+id});await sessions.sessionTask(out,false,s=>sessions.logout(out,s));
      assert.equal(revocations,1);assert.deepEqual(await fs.readdir(directory),[]);
    });
    await t.test('expired and corrupt session files and orphan temporary files are cleaned', async () => {
      const file=path.join(directory,'c'.repeat(64)+'.json');
      const iv=crypto.randomBytes(12), cipher=crypto.createCipheriv('aes-256-gcm',secret,iv);
      const body=Buffer.concat([cipher.update(JSON.stringify({until:Date.now()-1,refresh:'expired'})),cipher.final()]);
      await fs.writeFile(file,JSON.stringify([iv.toString('base64'),cipher.getAuthTag().toString('base64'),body.toString('base64')]));
      await fs.writeFile(path.join(directory,'d'.repeat(64)+'.json'),'broken');
      const temporary=path.join(directory,'e'.repeat(64)+'.json.'+'f'.repeat(16));await fs.writeFile(temporary,'orphan');
      await fs.utimes(temporary,new Date(0),new Date(0));
      await sessions.cleanupSessions();assert.deepEqual(await fs.readdir(directory),[]);
    });
    await t.test('definitive refresh 401 deletes vault and auth cookies; old session cannot restore',async()=>{
      const current=await newLogin();const e=authEvent('refresh',current);refreshFailure=401;
      try {await assert.rejects(sessions.sessionTask(e,false,s=>sessions.rotate(e,s)),{statusCode:401});}
      finally {refreshFailure=0;}
      await assert.rejects(fs.access(path.join(directory,current+'.json')));
      assert.ok(cookies(e).some(c=>c.startsWith('__Host-lr6_session=')&&c.includes('Max-Age=0')));
      const retry=authEvent('session',current);
      await assert.rejects(sessions.sessionTask(retry,false,s=>sessions.access(retry,s)),{statusCode:401});
    });
    await t.test('temporary refresh failures preserve exact vault, memory and cookie',async()=>{
      const current=await newLogin();const name=path.join(directory,current+'.json');const original=await fs.readFile(name,'utf8');
      for(const failure of [503,-1]){
        refreshFailure=failure;const e=authEvent('refresh',current);
        try {await assert.rejects(sessions.sessionTask(e,false,s=>sessions.rotate(e,s)));} finally {refreshFailure=0;}
        assert.equal(await fs.readFile(name,'utf8'),original);assert.deepEqual(cookies(e),[]);
        await sessions.sessionTask(event({cookie:'__Host-lr6_session='+current}),false,async s=>{assert.ok(s.access);assert.ok(s.refresh);});
      }
      const out=authEvent('logout',current);await sessions.sessionTask(out,false,s=>sessions.logout(out,s));
    });
    await t.test('delayed SSR headers cannot overwrite a later login or erase its cookie on 401',async()=>{
      const current=await newLogin();const read=event({cookie:'__Host-lr6_session='+current});
      await sessions.sessionTask(read,false,s=>sessions.identity(read,s));assert.deepEqual(cookies(read),[]);
      const rejected=event({cookie:'__Host-lr6_session='+current});refreshFailure=401;
      try {await assert.rejects(sessions.sessionTask(rejected,false,s=>sessions.rotate(rejected,s)),{statusCode:401});} finally {refreshFailure=0;}
      assert.deepEqual(cookies(rejected),[]);
      const next=await newLogin();assert.notEqual(current,next);
      assert.deepEqual(cookies(read),[]);assert.deepEqual(cookies(rejected),[]);
      await sessions.sessionTask(event({cookie:'__Host-lr6_session='+next}),false,s=>sessions.identity(event(),s));
      const out=authEvent('logout',next);await sessions.sessionTask(out,false,s=>sessions.logout(out,s));
    });
    await t.test('SSR/CSR GET/QUERY share keys; Java changes and concurrent reads revalidate', async () => {
      const init={headers:{Authorization:'Bearer access'}};const before=reads;
      const first=await students.studentResponse(event(),'/api/students?page=1',init);assert.equal((await first.json()).version,1);
      const e=event();await students.studentResponse(e,'/api/students',{...init,method:'QUERY',body:'{"limit":20,"page":1}'});
      assert.equal(e.node.res.getHeader('X-Data-Cache'),'HIT');assert.equal(reads-before,2);
      const clientConditional=await students.studentResponse(event(),'/api/students',{headers:{...init.headers,'If-None-Match':'"1"'}});
      assert.equal(clientConditional.status,304);assert.equal(await clientConditional.text(),'');
      version=2;const changed=await students.studentResponse(event(),'/api/students',init);assert.equal((await changed.json()).version,2);
      let unblock;release=new Promise(resolve=>unblock=resolve);
      const old=students.studentResponse(event(),'/api/students/123456',init);
      await new Promise(resolve=>setTimeout(resolve,30));version=3;
      const fresh=await students.studentResponse(event(),'/api/students/123456',init);assert.equal((await fresh.json()).version,3);
      unblock();await old;
      const again=await students.studentResponse(event(),'/api/students/123456',init);assert.equal((await again.json()).version,3);
    });
  } finally {
    await vite.close();await new Promise(resolve=>java.close(resolve));
    for(const key of Object.keys(process.env))if(!(key in original))delete process.env[key];Object.assign(process.env,original);
    await fs.rm(directory,{recursive:true,force:true});
  }
});
