const {authPost} = require('./auth-api.cjs');
const {test, expect} = require('@playwright/test');
const api = process.env.E2E_API_URL || 'http://127.0.0.1:18097/api';
const sessionKey = 'lr6.angular.session.v1';
const password = 'checkpoint-test-password';

async function createReader(request) {
    const username = `angular_${Date.now()}_${Math.floor(Math.random() * 100000)}`;
    const response = await authPost(request, api, 'register', {username, email: username + '@example.org', password});
    expect(response.status()).toBe(201);
    return username;
}

async function login(page, username, secret = password) {
    await page.goto('/login');
    await page.getByLabel('Имя пользователя', {exact: true}).fill(username);
    await page.getByLabel('Пароль', {exact: true}).fill(secret);
    await page.getByRole('button', {name: 'Войти', exact: true}).click();
    await expect(page).toHaveURL(/\/students(?:\?|$)/);
    await expect(page.getByRole('heading', {name: 'Студенты', exact: true})).toBeVisible();
}

test('registration validates locally and creates USER with protected routes and API', async ({page, request}) => {
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/login\?/);
    await page.getByRole('link', {name: 'Зарегистрироваться', exact: true}).click();
    await page.getByRole('button', {name: 'Зарегистрироваться', exact: true}).click();
    await expect(page.getByText('Заполните поле.').first()).toBeVisible();
    const username = `angular_form_${Date.now()}`;
    await page.getByLabel('Имя пользователя', {exact: true}).fill(username);
    await page.getByLabel('Email', {exact: true}).fill(username + '@example.org');
    await page.getByLabel('Пароль', {exact: true}).fill(password);
    let registrations = 0;
    await page.route('**/api/auth/register', async route => {
        registrations++;
        await new Promise(resolve => setTimeout(resolve, 250));
        await route.continue();
    });
    await page.getByRole('button', {name: 'Зарегистрироваться', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Создаём аккаунт…'})).toBeDisabled();
    await page.locator('form').evaluate(form => {
        for (let i = 0; i < 5; i++) form.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true}));
    });
    await expect(page).toHaveURL(/\/login\?.*registered/);
    expect(registrations).toBe(1);
    await page.getByLabel('Пароль', {exact: true}).fill(password);
    await page.getByRole('button', {name: 'Войти', exact: true}).click();
    await expect(page).toHaveURL(/\/students(?:\?|$)/);
    await page.getByRole('link', {name: 'Профиль', exact: true}).click();
    await expect(page.getByRole('definition').filter({hasText: username})).toHaveCount(2);
    await expect(page.getByText('USER — просмотр', {exact: true})).toBeVisible();
    await page.evaluate(key => sessionStorage.setItem(key, JSON.stringify({user: {role: 'ADMIN'}})), sessionKey);
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/forbidden$/);
    const session = await (await authPost(request, api, 'login', {username, password})).json();
    expect((await request.post(api + '/students', {headers: {Authorization: 'Bearer ' + session.accessToken}, data: {}})).status()).toBe(403);
});

test('registration conflicts appear only below their fields', async ({page, request}) => {
    const username = await createReader(request);
    await page.goto('/register');
    await expect(page.locator('p.hint')).toHaveCount(0);
    await page.getByLabel('Имя пользователя', {exact: true}).fill(username);
    await page.getByLabel('Email', {exact: true}).fill(username + '@example.org');
    await page.getByLabel('Пароль', {exact: true}).fill(password);
    await page.getByRole('button', {name: 'Зарегистрироваться', exact: true}).click();
    await expect(page.locator('#username-error')).toContainText('уже занято');
    await expect(page.locator('#email-error')).not.toBeEmpty();
    await expect(page.getByRole('alert')).toHaveCount(0);
});

test('ADMIN profile, SPA navigation, deep links and logout work', async ({page}) => {
    await login(page, process.env.E2E_ADMIN_USER || 'e2e-admin', process.env.E2E_ADMIN_PASSWORD || 'e2e-admin-password');
    await page.evaluate(() => window.checkpointDocument = 'same-document');
    await page.getByRole('link', {name: 'Профиль', exact: true}).click();
    await expect(page.getByText('ADMIN — администратор', {exact: true})).toBeVisible();
    expect(await page.evaluate(() => window.checkpointDocument)).toBe('same-document');
    await page.getByRole('link', {name: 'Права доступа', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Права администратора'})).toBeVisible();
    await page.goto('/profile');
    await expect(page.getByRole('heading', {name: 'Мой профиль'})).toBeVisible();
    await page.getByRole('button', {name: 'Выйти', exact: true}).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(await page.evaluate(key => sessionStorage.getItem(key), sessionKey)).toBeNull();
    await page.goto('/profile');
    await expect(page).toHaveURL(/\/login\?/);
});

test('expired access is refreshed and the protected destination opens', async ({page, request}) => {
    let lastAccess;
    page.on('request', req => {if (req.headers().authorization) lastAccess = req.headers().authorization;});
    await login(page, await createReader(request));
    const original = lastAccess;
    let refreshes = 0;
    page.on('request', req => {if (req.url().endsWith('/auth/refresh')) refreshes++;});
    await page.waitForTimeout(3300);
    await page.getByRole('link', {name: 'Профиль', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Мой профиль'})).toBeVisible();
    const replacement = lastAccess;
    expect(replacement).not.toBe(original);
    expect(refreshes).toBe(1);
});

test('connection failure preserves the session and retry restores the page', async ({page, request}) => {
    await login(page, await createReader(request));
    await page.route('**/api/auth/me', route => route.abort());
    await page.getByRole('link', {name: 'Профиль', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Не удалось проверить сессию'})).toBeVisible();
    expect((await page.context().cookies()).some(c => c.name === '__Host-lr6_session')).toBe(true);
    await page.unroute('**/api/auth/me');
    await page.getByRole('link', {name: 'Повторить', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Мой профиль'})).toBeVisible();
});

test('login errors and duplicate-submit protection work on narrow screens', async ({page, request}) => {
    const username = await createReader(request);
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/login');
    await page.getByLabel('Имя пользователя', {exact: true}).fill(username);
    await page.getByLabel('Пароль', {exact: true}).fill('   ');
    await page.getByRole('button', {name: 'Войти', exact: true}).click();
    await expect(page.getByRole('alert')).toHaveText('Все поля должны быть заполнены');
    await expect(page.locator('.field-error')).toHaveText(['', '']);
    await page.getByLabel('Пароль', {exact: true}).fill('incorrect-password');
    await page.getByRole('button', {name: 'Войти', exact: true}).click();
    await expect(page.getByRole('alert')).toHaveText('Неверные данные для входа');
    let count = 0;
    await page.route('**/api/auth/login', async route => {
        count++;
        await new Promise(resolve => setTimeout(resolve, 250));
        await route.continue();
    });
    await page.getByLabel('Пароль', {exact: true}).fill(password);
    await page.getByRole('button', {name: 'Войти', exact: true}).click();
    await expect(page.getByRole('button', {name: 'Входим…'})).toBeDisabled();
    await page.locator('form').evaluate(form => form.dispatchEvent(new Event('submit', {bubbles: true, cancelable: true})));
    await expect(page).toHaveURL(/\/students(?:\?|$)/);
    expect(count).toBe(1);
    await page.getByRole('link', {name: 'Профиль', exact: true}).click();
    await expect(page.getByRole('heading', {name: 'Мой профиль'})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path: '.runtime/testing/angular-profile-mobile.png', fullPage: true});
});

test('JWTs stay out of storage; HttpOnly cookie restores guards and CSRF blocks forged requests', async ({page, request}) => {
    const username = await createReader(request);
    const responses = [];
    page.on('response', response => { if (/\/auth\/(login|refresh)$/.test(response.url())) responses.push(response.json()); });
    await login(page, username);
    const cookie = (await page.context().cookies()).find(c => c.name === '__Host-lr6_session');
    expect(cookie).toMatchObject({httpOnly: true, secure: true, sameSite: 'Strict', path: '/'});
    expect(await page.evaluate(() => document.cookie)).not.toContain('__Secure-lr6_refresh');
    expect(await page.evaluate(() => Object.values(sessionStorage).concat(Object.values(localStorage)).some(v => /accessToken|refreshToken/.test(v)))).toBe(false);
    expect((await page.request.post(api + '/auth/refresh')).status()).toBe(403);
    expect((await page.request.post(api + '/auth/logout')).status()).toBe(403);
    let restores = 0;
    page.on('request', req => {if (req.url().endsWith('/auth/session')) { restores++; expect(req.postData()).toBeNull(); }});
    await page.goto('/profile');
    await expect(page.locator('dl')).toContainText(username);
    expect(restores).toBe(1);
    const replacement = (await page.context().cookies()).find(c => c.name === '__Host-lr6_session');
    expect(replacement.value).toBe(cookie.value);
    expect((await page.context().cookies()).some(c => c.name === '__Secure-lr6_refresh')).toBe(false);
    const rotated = await authPost(page.request, new URL('/api', page.url()).href, 'refresh');
    expect(rotated.status()).toBe(200);
    expect((await page.context().cookies()).find(c => c.name === '__Host-lr6_session').value).toBe(cookie.value);
    for (const response of await Promise.all(responses)) expect(response).not.toHaveProperty('refreshToken');
    const other = await page.context().newPage();
    await Promise.all([page.reload(), other.goto('/profile')]);
    await expect(page.locator('dl')).toContainText(username);
    await expect(other.locator('dl')).toContainText(username);
    await other.close();

    await page.getByRole('button', {name: '\u0412\u044b\u0439\u0442\u0438', exact: true}).click();
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.context().cookies()).some(c => c.name === '__Host-lr6_session')).toBe(false);
});
