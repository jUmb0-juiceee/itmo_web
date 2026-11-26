const {authPost} = require('./auth-api.cjs');
const {test, expect} = require('@playwright/test');
const api = process.env.E2E_API_URL || 'http://127.0.0.1:18084/api';
const admin = {username: process.env.E2E_ADMIN_USER || 'e2e-admin', password: process.env.E2E_ADMIN_PASSWORD || 'e2e-admin-password'};
test.use({timezoneId: 'America/Los_Angeles'});

async function token(request) {
    const response = await authPost(request, api, 'login', admin);
    expect(response.status()).toBe(200);
    return (await response.json()).accessToken;
}

async function seed(request, records) {
    const access = await token(request);
    for (const record of records) {
        const response = await request.post(api + '/students', {headers: {Authorization: 'Bearer ' + access}, data: {
            fio: 'Иванов Иван Иванович', group: 'M3301', notes: '', ...record,
        }});
        expect(response.status()).toBe(201);
    }
}

async function login(page, credentials = admin) {
    await page.goto('/login');
    await page.locator('#username').fill(credentials.username);
    await page.locator('#password').fill(credentials.password);
    await page.getByRole('button', {name: 'Войти', exact: true}).click();
    await expect(page).toHaveURL(/\/students$/);
    await expect(page.getByRole('heading', {name: 'Студенты', exact: true})).toBeVisible();
}

test('ADMIN validates, creates, changes ISU with PATCH, clears settlement and deletes without reloading', async ({page, request}) => {
    await seed(request, [{isu: 882002}]);
    await login(page);
    await page.evaluate(() => window.stageTwoDocument = 'same-document');
    await page.getByRole('link', {name: 'Добавить студента'}).click();
    await page.getByRole('button', {name: 'Сохранить', exact: true}).click();
    await expect(page.getByText('Заполните поле.').first()).toBeVisible();
    await page.locator('#student-isu').fill('882002');
    await page.locator('#student-fio').fill('Иванов Иван Иванович');
    await page.locator('#student-group').fill('M3301');
    await page.locator('#student-dorm').fill('2');
    await page.getByRole('button', {name: 'Сохранить', exact: true}).click();
    await expect(page.getByRole('alert')).toContainText('Заполните общежитие');
    await page.locator('#student-room').fill('202');
    await page.locator('#student-date').fill('2026-09-01');
    await page.getByLabel('Иностранный студент', {exact: true}).check();
    await page.locator('#student-notes').fill('Исходная заметка');
    await page.getByRole('button', {name: 'Сохранить', exact: true}).click();
    await expect(page.locator('#student-isu-error')).toContainText('уже существует');
    await page.locator('#student-isu').fill('882001');
    await page.getByRole('button', {name: 'Сохранить', exact: true}).click();
    await expect(page).toHaveURL(/\/students\/882001$/);
    await expect(page.locator('dl')).toContainText('01.09.2026');
    await page.getByRole('link', {name: 'Редактировать', exact: true}).click();
    await expect(page.locator('#student-notes')).toHaveValue('Исходная заметка');
    await page.locator('#student-isu').fill('882003');
    await page.locator('#student-dorm').fill('');
    await page.locator('#student-room').fill('');
    await page.locator('#student-date').fill('');
    await page.getByLabel('Иностранный студент', {exact: true}).uncheck();
    const note = '<img src=x onerror="window.stageTwoXss=true">';
    await page.locator('#student-notes').fill(note);
    const pending = page.waitForRequest(req => req.method() === 'PATCH' && req.url().endsWith('/students/882001'));
    await page.getByRole('button', {name: 'Сохранить', exact: true}).click();
    const patch = await pending;
    expect(patch.postDataJSON()).toMatchObject({isu: 882003, dorm: null, room: null, date: null, isForeigner: false});
    await expect(page).toHaveURL(/\/students\/882003$/);
    await expect(page.locator('dl')).toContainText('Не указано');
    await expect(page.locator('.notes-full')).toHaveText(note);
    expect(await page.locator('.notes-full img').count()).toBe(0);
    expect(await page.evaluate(() => window.stageTwoXss)).toBeUndefined();
    expect(await page.evaluate(() => window.stageTwoDocument)).toBe('same-document');
    await page.reload();
    await expect(page.locator('.notes-full')).toHaveText(note);
    await page.getByRole('button', {name: 'Удалить студента'}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'Отмена'}).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', {name: 'Удалить студента'}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'Удалить', exact: true}).click();
    await expect(page).toHaveURL(/\/students$/);
    await expect(page.locator('tbody')).not.toContainText('882003');
    await page.goto('/students/882003');
    await expect(page.getByRole('alert')).toContainText('не найдены');
});

test('all fields filter through QUERY and search, clearing, sorting and return preserve criteria', async ({page, request}) => {
    await seed(request, [
        {isu: 882101, dorm: 2, room: 202, date: '2026-09-01', isForeigner: false, notes: 'filter-target %_'},
        {isu: 882102, dorm: 2, room: 203, date: '2026-09-02', isForeigner: true, notes: 'filter-other'},
    ]);
    await login(page);
    await page.locator('.filters-panel summary').click();
    await page.locator('#filter-group').fill('M3301');
    await page.locator('#filter-dorm').fill('2');
    await page.locator('#filter-room').fill('202');
    await page.locator('#filter-foreigner').selectOption('false');
    let pending = page.waitForResponse(r => r.request().method() === 'QUERY' && r.status() === 200);
    await page.getByRole('button', {name: 'Применить фильтры'}).click();
    let response = await pending;
    expect(response.request().postDataJSON()).toMatchObject({group: 'M3301', dorm: 2, room: 202, isForeigner: false});
    for (const search of ['filter-target', '']) {
        pending = page.waitForResponse(r => r.request().method() === 'QUERY' && r.request().postDataJSON().search === search && r.status() === 200);
        if (search) await page.locator('#student-search').fill(search);
        else await page.getByRole('button', {name: 'Очистить поиск'}).click();
        await pending;
        await expect(page.locator('tbody tr')).toHaveCount(1);
    }
    await page.locator('#filter-isu').fill('882101');
    await page.locator('#filter-fio').fill('ИВАНОВ');
    await page.locator('#filter-date').fill('2026-09-01');
    await page.locator('#filter-notes').fill('%_');
    pending = page.waitForResponse(r => r.request().method() === 'QUERY' && r.request().postDataJSON().isu === 882101 && r.status() === 200);
    await page.getByRole('button', {name: 'Применить фильтры'}).click();
    expect((await pending).request().postDataJSON()).toMatchObject({isu: 882101, fio: 'ИВАНОВ', date: '2026-09-01', notes: '%_'});
    pending = page.waitForResponse(r => r.request().method() === 'QUERY' && r.request().postDataJSON().sort === 'isu,desc' && r.status() === 200);
    await page.locator('#student-sort').selectOption('isu,desc');
    await pending;
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.getByRole('columnheader', {name: 'Заметки', exact: true})).toHaveCount(0);
    await expect(page.locator('tbody').getByRole('link', {name: 'Досье', exact: true})).toHaveCount(0);
    await page.locator('tbody tr').getByRole('button', {name: 'Изменить', exact: true}).click();
    await expect(page).toHaveURL(/\/students\/882101\/edit$/);
    await page.getByRole('link', {name: 'Отмена', exact: true}).click();
    await expect(page).toHaveURL(/\/students$/);
    await expect(page.locator('#student-sort')).toHaveValue('isu,desc');
    await page.locator('tbody tr').getByRole('link').click();
    await expect(page.locator('dl')).toContainText('01.09.2026');
    await page.getByRole('link', {name: 'К списку студентов', exact: false}).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('#student-sort')).toHaveValue('isu,desc');
    await page.locator('.filters-panel summary').click();
    await expect(page.locator('#filter-isu')).toHaveValue('882101');
    pending = page.waitForResponse(r => r.request().method() === 'GET' && r.url().includes('/students?') && r.status() === 200);
    await page.getByRole('button', {name: 'Сбросить фильтры'}).click();
    await pending;
});

test('switchMap cancels a stale response and errors do not terminate the list stream', async ({page, request}) => {
    await seed(request, [
        {isu: 882301, notes: 'slow-stream-marker'},
        {isu: 882302, notes: 'fast-stream-marker'},
    ]);
    await login(page);
    let releaseSlow;
    const gate = new Promise(resolve => releaseSlow = resolve);
    let slowStarted;
    const started = new Promise(resolve => slowStarted = resolve);
    await page.route('**/api/students?*', async route => {
        const search = new URL(route.request().url()).searchParams.get('search');
        if (search === 'slow-stream-marker') {
            const response = await route.fetch();
            slowStarted();
            await gate;
            await route.fulfill({response}).catch(() => {});
        } else if (search === 'server-failure-marker') {
            await route.fulfill({status: 500, json: {error: 'Test server failure'}});
        } else await route.continue();
    });
    await page.locator('#student-search').fill('slow-stream-marker');
    await started;
    await page.locator('#student-search').fill('fast-stream-marker');
    await expect(page.locator('tbody')).toContainText('882302');
    releaseSlow();
    await expect(page.locator('tbody')).not.toContainText('882301');
    await page.locator('#student-search').fill('server-failure-marker');
    await expect(page.getByRole('alert')).toContainText('Ошибка сервера');
    await page.locator('#student-search').fill('fast-stream-marker');
    await expect(page.locator('tbody')).toContainText('882302');
});

test('deleting the last row of the last page returns to a valid page', async ({page, request}) => {
    await seed(request, Array.from({length: 11}, (_, i) => ({isu: 882200 + i, notes: 'pagination-marker'})));
    await login(page);
    await page.locator('#student-search').fill('pagination-marker');
    await expect(page.locator('tbody tr')).toHaveCount(11);
    await page.getByLabel('Записей на странице').selectOption({label: '10'});
    await expect(page.locator('tbody tr')).toHaveCount(10);
    await page.getByRole('button', {name: 'Далее', exact: true}).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await page.locator('tbody tr').getByRole('button', {name: 'Удалить', exact: true}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'Удалить', exact: true}).click();
    await expect(page.getByText('Страница 1 из 1', {exact: true})).toBeVisible();
    await expect(page.locator('tbody tr')).toHaveCount(10);
});

test('USER can view a dossier but cannot open create or edit routes', async ({page, request}) => {
    const username = 'stage2_reader_' + Date.now();
    const password = 'stage2-reader-password';
    expect((await authPost(request, api, 'register', {username, email: username + '@example.org', password})).status()).toBe(201);
    await login(page, {username, password});
    await expect(page.getByRole('link', {name: 'Добавить студента'})).toHaveCount(0);
    await expect(page.locator('tbody').getByRole('button', {name: 'Удалить', exact: true})).toHaveCount(0);
    await page.goto('/students/882002');
    await expect(page.getByRole('heading', {name: 'Досье студента'})).toBeVisible();
    await expect(page.getByRole('link', {name: 'Редактировать', exact: true})).toHaveCount(0);
    for (const path of ['/students/new', '/students/882002/edit']) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/forbidden$/);
    }
    await page.goto('/students');
    await page.setViewportSize({width: 390, height: 844});
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({path: '.runtime/testing/students-mobile.png', fullPage: true});
});

test('a submitted write completes and refreshes the list after leaving the form', async ({page}) => {
    await login(page);
    await page.goto('/students/new');
    await page.locator('#student-isu').fill('882401');
    await page.locator('#student-fio').fill('\u0418\u0432\u0430\u043d\u043e\u0432 \u0418\u0432\u0430\u043d \u0418\u0432\u0430\u043d\u043e\u0432\u0438\u0447');
    await page.locator('#student-group').fill('M3301');
    let release;
    const gate = new Promise(resolve => release = resolve);
    let arrived;
    const submitted = new Promise(resolve => arrived = resolve);
    await page.route('**/api/students', async route => {
        if (route.request().method() !== 'POST') return route.continue();
        arrived(); await gate;
        const response = await route.fetch();
        await route.fulfill({response});
    });
    await page.locator('button[type=submit]').click();
    await submitted;
    await page.locator('a.back-link').click();
    await expect(page).toHaveURL(/\/students$/);
    await page.locator('#student-search').fill('');
    await page.locator('#student-sort').selectOption('isu,desc');
    release();
    await expect(page.locator('tbody')).toContainText('882401');
});
