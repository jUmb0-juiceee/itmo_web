const {test,expect}=require('@playwright/test');
const {authPost}=require('./auth-api.cjs');
const java=process.env.E2E_JAVA_API_URL || 'http://127.0.0.1:18087/api';
const admin={username:process.env.E2E_ADMIN_USER||'e2e-admin',password:process.env.E2E_ADMIN_PASSWORD||'e2e-admin-password'};
async function login(page) {
 await page.goto('/login');await page.locator('#username').fill(admin.username);await page.locator('#password').fill(admin.password);
 await page.locator('button[type=submit]').click();await expect(page).toHaveURL(/\/students(?:\?|$)/);
}
async function token(request,base) {const r=await authPost(request,base,'login',admin);expect(r.status()).toBe(200);return (await r.json()).accessToken;}
async function historyNavigate(page,path) {await page.evaluate(path=>{history.pushState({},'',path);dispatchEvent(new PopStateEvent('popstate'));},path);}
async function seed(request,records) {
 const bearer=await token(request,java);
 for(const record of records)expect((await request.post(java+'/students',{headers:{Authorization:'Bearer '+bearer},data:{fio:'Иванов Иван Иванович',group:'M3301',...record}})).status()).toBe(201);
}
async function remove(request,ids) {const bearer=await token(request,java);for(const id of ids)await request.delete(java+'/students/'+id,{headers:{Authorization:'Bearer '+bearer}});}

test('SSR clamps nonexistent pages and delegates bad scalars to the same Java parser as GET and QUERY',async({page,baseURL})=>{
 await login(page);
 let result=await page.goto('/students?page=999999');expect(result.status()).toBe(200);
 await expect(page.locator('.pagination button').last()).toBeDisabled();await expect(page.locator('tbody tr').first()).toBeVisible();
 await expect.poll(()=>new URL(page.url()).searchParams.get('page')).not.toBe('999999');
 for(const [field,value]of [['isForeigner','oops'],['dorm','1.1'],['date','2026-02-30']]) {
  result=await page.goto('/students?'+field+'='+value);expect(result.status()).toBe(400);
  result=await page.goto('/students?group=M3301&fio=Иванов&notes=invalid-query&'+field+'='+value);expect(result.status()).toBe(400);
  const headers={Authorization:'Bearer '+(await authPost(page.request,baseURL+'/api','session').then(r=>r.json())).accessToken};
  const get=await page.request.get(baseURL+'/api/students?'+field+'='+value,{headers});
  const query=await page.request.fetch(baseURL+'/api/students',{method:'QUERY',headers,data:{[field]:value}});
  expect(get.status()).toBe(400);expect(query.status()).toBe(400);
 }
 const headers={Authorization:'Bearer '+(await authPost(page.request,baseURL+'/api','session').then(r=>r.json())).accessToken};
 const get=await page.request.get(baseURL+'/api/students?page=oops&limit=7',{headers});
 const query=await page.request.fetch(baseURL+'/api/students',{method:'QUERY',headers,data:{page:'oops',limit:7}});
 expect(await get.json()).toEqual(await query.json());
});

test('proxy preserves HEAD, OPTIONS, Allow, Location and direct-Java cache invalidation',async({page,request,baseURL})=>{
 const marker='direct-cache-'+Date.now();await seed(request,[{isu:887501,notes:marker}]);
 try {
  await login(page);
  const front=baseURL+'/api';
  const session=await (await authPost(page.request,front,'session')).json();const headers={Authorization:'Bearer '+session.accessToken};
  const head=await page.request.head(front+'/students');expect(head.status()).toBe(200);expect(await head.body()).toHaveLength(0);
  for(const suffix of ['/students','/students/887501']) {
   const direct=await request.fetch(java+suffix,{method:'OPTIONS'});const proxy=await page.request.fetch(front+suffix,{method:'OPTIONS'});
   expect(proxy.status()).toBe(direct.status());expect(proxy.headers().allow).toBe(direct.headers().allow);
  }
  const warm=await page.request.get(front+'/students/887501',{headers});expect(warm.status()).toBe(200);
  const hit=await page.request.get(front+'/students/887501',{headers});expect(hit.headers()['x-data-cache']).toBe('HIT');
  const rawToken=await token(request,java);
  expect((await request.patch(java+'/students/887501',{headers:{Authorization:'Bearer '+rawToken},data:{notes:marker+'-changed'}})).status()).toBe(200);
  const changed=await page.request.get(front+'/students/887501');expect((await changed.json()).notes).toBe(marker+'-changed');expect(changed.headers()['x-data-cache']).toBe('MISS');
  const listPath=baseURL+'/students?search='+marker;
  await page.request.get(listPath);
  const shared=await page.request.get(front+'/students?search='+marker);expect(shared.headers()['x-data-cache']).toBe('HIT');
  expect((await request.delete(java+'/students/887501',{headers:{Authorization:'Bearer '+rawToken}})).status()).toBe(204);
  const after=await Promise.all([page.request.get(front+'/students/887501'),page.request.get(front+'/students?search='+marker)]);
  expect(after[0].status()).toBe(404);expect((await after[1].json()).pagination.total).toBe(0);
  const current=await (await authPost(page.request,front,'session')).json();
  const create=await page.request.post(front+'/students',{headers:{Authorization:'Bearer '+current.accessToken},data:{isu:887504,fio:'Иванов Иван Иванович',group:'M3301'}});
  expect(create.status()).toBe(201);expect(create.headers().location).toBe('/api/students/887504');
  const unsupported=await page.request.delete(front+'/students',{headers:{Authorization:'Bearer '+current.accessToken}});
  expect(unsupported.status()).toBe(405);expect(unsupported.headers().allow).toContain('QUERY');
 } finally {await remove(request,[887501,887504]);}
});

test('injectLoad updates reused list, dossier and edit components on browser history navigation',async({page,request})=>{
 const marker='route-reuse-'+Date.now();await seed(request,[{isu:887502,notes:marker+'-one'},{isu:887503,notes:marker+'-two'}]);
 try {
  await login(page);await page.goto('/students?search='+marker+'-one');await expect(page.locator('tbody')).toContainText('887502');
  await historyNavigate(page,'/students?search='+marker+'-two');await expect(page.locator('tbody')).toContainText('887503');await expect(page.locator('tbody')).not.toContainText('887502');
  await expect(page.locator('#student-search')).toHaveValue(marker+'-two');
  await page.goto('/students/887502');await expect(page.locator('dl')).toContainText('887502');
  await historyNavigate(page,'/students/887503');await expect(page.locator('dl')).toContainText('887503');await expect(page.locator('.notes-full')).toHaveText(marker+'-two');
  await page.goto('/students/887502/edit');await expect(page.locator('#student-isu')).toHaveValue('887502');
  await historyNavigate(page,'/students/887503/edit');await expect(page.locator('#student-isu')).toHaveValue('887503');await expect(page.locator('#student-notes')).toHaveValue(marker+'-two');
  await page.goto('/students?search='+marker);await expect(page.locator('#student-search')).toBeEnabled();
  await page.locator('a[href="/students/887502"]').click();
  await page.getByRole('button',{name:'Удалить студента'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Удалить',exact:true}).click();
  await expect(page.locator('#student-search')).toHaveValue(marker);await expect(page.locator('tbody')).toContainText('887503');
  await expect(page.locator('tbody')).not.toContainText('887502');
 } finally {await remove(request,[887502,887503]);}
});

test('protected CSR reads wait for bootstrap and never send an empty bearer token',async({page})=>{
 await login(page);
 let release,arrived;const gate=new Promise(r=>release=r),started=new Promise(r=>arrived=r);
 await page.route('**/api/auth/session',async route=>{arrived();await gate;await route.continue();});
 const protectedReads=[];page.on('request',r=>{if(/\/api\/students(?:\?|$)/.test(r.url()))protectedReads.push(r);});
 await page.reload();await started;
 await expect(page.locator('#student-search')).toBeDisabled();await page.waitForTimeout(450);expect(protectedReads).toHaveLength(0);
 const restored=page.waitForResponse(r=>r.url().endsWith('/auth/session')&&r.status()===200);
 release();await restored;await page.unroute('**/api/auth/session');
 await expect(page.locator('header button')).toBeVisible();
 const response=page.waitForResponse(r=>r.url().includes('/api/students?')&&r.status()===200);
 await page.locator('#student-search').fill('bootstrap-ready');await response;
 for(const request of protectedReads)expect(request.headers().authorization).toMatch(/^Bearer .+/);
});
