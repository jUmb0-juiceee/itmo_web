const {test, expect} = require('@playwright/test');
const {authPost} = require('./auth-api.cjs');
const api = process.env.E2E_API_URL || 'http://127.0.0.1:18097/api';
const secret = 'ssr-test-password';
async function reader(request) {
    const username = `ssr_${Date.now()}_${Math.floor(Math.random()*100000)}`;
    expect((await authPost(request, api, 'register', {username, email: username+'@example.org', password: secret})).status()).toBe(201);
    return username;
}
async function login(page, username, password = secret) {
    await page.goto('/login');
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await page.locator('button[type=submit]').click();
    await expect(page).toHaveURL(/\/students(?:\?|$)/);
    await expect(page.locator('tbody')).toBeVisible();
}
async function rootCookie(page) {
    return (await page.context().cookies()).filter(c=>c.path==='/').map(c=>`${c.name}=${c.value}`).join('; ');
}

test('SSR renders private data without JavaScript, protects routes and returns real 404', async ({page, browser, request, baseURL}) => {
    const anonymous = await request.get(baseURL+'/students', {maxRedirects: 0});
    expect(anonymous.status()).toBe(302);
    expect(anonymous.headers().location).toContain('/login?returnUrl=');
    const username = await reader(request);
    await login(page, username);
    const context = await browser.newContext({javaScriptEnabled: false});
    await context.addCookies(await page.context().cookies());
    const plain = await context.newPage();
    const response = await plain.goto(baseURL+'/students');
    expect(response.status()).toBe(200);
    await expect(plain.locator('tbody tr').first()).toBeVisible();
    const html = await response.text();
    expect(html).toContain('<tbody');
    expect(html).not.toMatch(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/);
    const id = await plain.locator('tbody tr').first().locator('td').first().innerText();
    const dossier = await plain.goto(baseURL+'/students/'+id);
    expect(dossier.status()).toBe(200);
    await expect(plain.locator('dl')).toContainText(id);
    const missing = await plain.goto(baseURL+'/students/900099');
    expect(missing.status()).toBe(404);
    await expect(plain.getByRole('heading')).toContainText('Студент не найден');
    const unknown = await plain.goto(baseURL+'/unknown-page');
    expect(unknown.status()).toBe(404);
    const forbidden = await plain.goto(baseURL+'/students/new');
    expect(forbidden.status()).toBe(403);
    expect(plain.url()).toContain('/forbidden');
    await context.close();
});

test('SSR cache has hits and is invalidated by CRUD without leaking user state', async ({page, browser, request, playwright, baseURL}) => {
    const username = await reader(request);
    await login(page, username);
    const headers = {Cookie: await rootCookie(page)};
    const marker = 'cache_'+Date.now();
    const path = baseURL+'/students?search='+marker;
    const first = await request.get(path, {headers});
    const second = await request.get(path, {headers});
    expect(first.headers()['x-data-cache']).toBe('MISS');
    expect(second.headers()['x-data-cache']).toBe('HIT');
    const adminContext = await playwright.request.newContext();
    const admin = await (await authPost(adminContext, api, 'login', {username: process.env.E2E_ADMIN_USER || 'e2e-admin', password: process.env.E2E_ADMIN_PASSWORD || 'e2e-admin-password'})).json();
    await adminContext.dispose();
    const authorization = {Authorization: 'Bearer '+admin.accessToken};
    expect((await request.post(baseURL+'/api/students', {headers: authorization, data: {isu: 883901, fio: 'Иванов Иван Иванович', group:'M3301', notes:marker}})).status()).toBe(201);
    const changed = await request.get(path, {headers});
    expect(changed.headers()['x-data-cache']).toBe('MISS');
    expect(await changed.text()).toContain('883901');
    expect((await request.delete(baseURL+'/api/students/883901', {headers: authorization})).status()).toBe(204);
    const otherName = await reader(request);
    const context = await browser.newContext();
    const other = await context.newPage();
    await login(other, otherName);
    const own = await request.get(baseURL+'/profile', {headers});
    const theirs = await other.request.get(baseURL+'/profile', {headers: {Cookie:await rootCookie(other)}});
    expect(await own.text()).toContain(username);
    expect(await own.text()).not.toContain(otherName);
    expect(await theirs.text()).toContain(otherName);
    expect(await theirs.text()).not.toContain(username);
    await context.close();
});

test('three tabs restore concurrently after expiration and logout propagates to all tabs', async ({page, request, baseURL}) => {
    const username = await reader(request);
    await login(page, username);
    const second = await page.context().newPage();
    const third = await page.context().newPage();
    const pages = [page, second, third];
    for (let round=0; round<2; round++) {
        await page.waitForTimeout(3300);
        await Promise.all(pages.map(p=>p.goto(baseURL+'/profile')));
        for (const current of pages) await expect(current.locator('dl')).toContainText(username);
    }
    await page.getByRole('button', {name:'Выйти', exact:true}).click();
    for (const current of pages) await expect(current).toHaveURL(/\/login(?:\?|$)/);
    expect((await page.context().cookies()).some(c=>c.name==='__Host-lr6_session'||c.name==='__Secure-lr6_refresh')).toBe(false);
    await second.close(); await third.close();
});
