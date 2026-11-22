const {defineConfig} = require('@playwright/test');
const frontendPort = Number(process.env.E2E_FRONTEND_PORT || 15501);
const apiPort = Number(new URL(process.env.E2E_API_URL || 'http://127.0.0.1:18084/api').port);

module.exports = defineConfig({
    testDir: '.',
    testMatch: '*.spec.cjs',
    outputDir: '../../test-results/angular',
    workers: 1,
    timeout: 30000,
    use: {baseURL: `http://127.0.0.1:${frontendPort}`, channel: 'chrome', headless: true},
    webServer: process.env.E2E_EXTERNAL_SERVER === 'true' ? undefined : {
        command: `python -X utf8 scripts/spa_server.py --port ${frontendPort} --api-port ${apiPort}`,
        cwd: require('path').resolve(__dirname, '../..'),
        url: `http://127.0.0.1:${frontendPort}/login`,
        reuseExistingServer: false,
    },
});
