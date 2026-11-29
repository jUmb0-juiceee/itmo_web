"""Exercise the real Docker/Nginx stack without touching the working database."""
from pathlib import Path
import argparse
import base64
import json
import os
import secrets
import shutil
import sys
import urllib.error
import urllib.request
from http.cookies import SimpleCookie

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import project
from run import run_logged, exclusive_run

ROOT = project.ROOT
PROJECT = 'itmo-lr5-stack-tests'
LOGS = ROOT / '.runtime/testing'


def http(base, path, method='GET', data=None, token=None, cookies=None):
    headers = {'Content-Type': 'application/json'}
    if cookies:
        headers['Cookie'] = '; '.join(f'{key}={value}' for key, value in cookies.items())
    if token:
        headers['Authorization'] = 'Bearer ' + token
    if method == 'POST' and path.startswith('/api/auth/'):
        _, payload, _ = http(base, '/api/auth/csrf')
        csrf = json.loads(payload)['token']
        headers['X-XSRF-TOKEN'] = csrf
        headers['Cookie'] = '__Secure-lr5_csrf=' + csrf
    request = urllib.request.Request(base + path, method=method, headers=headers,
                                     data=json.dumps(data).encode() if data is not None else None)
    with urllib.request.urlopen(request, timeout=20) as response:
        return response.status, response.read(), response.headers


def frontend_auth(base, action, data=None, cookies=None):
    cookies = dict(cookies or {})
    _, payload, headers = http(base, '/api/auth/csrf', cookies=cookies)
    def collect(headers):
        for raw in headers.get_all('Set-Cookie', []):
            parsed = SimpleCookie(); parsed.load(raw)
            cookies.update({key: value.value for key, value in parsed.items() if value.value})
    collect(headers)
    request = urllib.request.Request(base + '/api/auth/' + action, method='POST',
        data=json.dumps(data).encode() if data is not None else b'', headers={
            'Content-Type': 'application/json', 'X-XSRF-TOKEN': json.loads(payload)['token'],
            'Cookie': '; '.join(f'{key}={value}' for key, value in cookies.items())})
    with urllib.request.urlopen(request, timeout=20) as response:
        collect(response.headers)
        return json.loads(response.read()), cookies


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--retry-browser-failed', action='store_true', help='Repeat only failed Playwright cases, then continue API/restart checks.')
    args = parser.parse_args()
    LOGS.mkdir(parents=True, exist_ok=True)
    seed = LOGS / 'stack-import'
    seed.mkdir(exist_ok=True)
    if os.name != 'nt':
        seed.chmod(0o777)
    shutil.copy2(project.prepare_import(), seed / 'students.initial.json')
    # Ignore all inherited application secrets and working-project configuration.
    prefixes = ('DB_', 'JWT_', 'BOOTSTRAP_', 'IMPORT_', 'SERVER_', 'FRONTEND_', 'CORS_', 'COMPOSE_', 'E2E_')
    env = {k: v for k, v in os.environ.items() if not k.startswith(prefixes)}
    env.update(COMPOSE_PROJECT_NAME=PROJECT, DB_NAME='students_lr5_stack_test', DB_USER='lr5_stack_test',
               DB_PASSWORD=secrets.token_urlsafe(24), DB_PORT='55467', SERVER_PORT='18088', FRONTEND_PORT='15504',
               JWT_SECRET=base64.b64encode(secrets.token_bytes(32)).decode(), FRONTEND_SESSION_SECRET=base64.b64encode(secrets.token_bytes(32)).decode(), JWT_ISSUER=PROJECT,
               JWT_ACCESS_TTL='3s', JWT_REFRESH_TTL='10m', RATE_LIMIT_MAX_REQUESTS='10000',
               BOOTSTRAP_ADMIN_ENABLED='true', BOOTSTRAP_ADMIN_USERNAME='e2e-admin',
               BOOTSTRAP_ADMIN_EMAIL='e2e-admin@example.org', BOOTSTRAP_ADMIN_PASSWORD='e2e-admin-password',
               IMPORT_STUDENTS_ENABLED='true', IMPORT_DIRECTORY=seed.as_posix(),
               E2E_EXTERNAL_SERVER='true', E2E_FRONTEND_PORT='15504',
               E2E_API_URL='http://127.0.0.1:15504/api', E2E_ADMIN_USER='e2e-admin',
               E2E_JAVA_API_URL='http://127.0.0.1:18088/api',
               E2E_ADMIN_PASSWORD='e2e-admin-password')
    compose = ['docker', 'compose', '--project-name', PROJECT, '--env-file', str(ROOT / '.env.example'),
               '-f', str(project.COMPOSE_FILE)]
    base = 'http://127.0.0.1:15504'
    report = {'status': 'failed', 'project': PROJECT, 'database': env['DB_NAME']}
    with exclusive_run():
        for port in (55467, 18088, 15504):
            if not project.port_available(port):
                raise RuntimeError(f'Stack test port {port} is occupied.')
        try:
            run_logged([*compose, 'up', '-d', '--build'],
                       env, 'stack-start.log', timeout=1200)
            project.wait_healthy(compose, env)
            imported = json.loads((seed / 'report.json').read_text(encoding='utf-8'))
            assert imported['validated'] == 122 and imported['imported'] == 122, imported
            report['first_import'] = True
            # The full browser suite exercises Nginx and the Analog server together.
            browser_args = ['cmd', '/c', 'npm', 'run', 'test:e2e']
            if args.retry_browser_failed:
                browser_args.extend(['--', '--last-failed'])
                report['browser_scope'] = 'previously failed scenarios'
            run_logged(browser_args, env, 'stack-browser-retry.log' if args.retry_browser_failed else 'stack-browser.log', timeout=300)
            report['browser'] = True
            env['JWT_ACCESS_TTL'] = '15m'
            env['JWT_REFRESH_TTL'] = '7d'
            env['RATE_LIMIT_MAX_REQUESTS'] = '100'
            env['IMPORT_STUDENTS_ENABLED'] = 'false'
            run_logged([*compose, 'up', '-d'], env, 'stack-normal-ttl.log')
            project.wait_healthy(compose, env)
            run_logged([sys.executable, ROOT / 'testing/rate_limit.py'], env, 'stack-rate-limit.log', timeout=180)
            report['normal_rate_limit'] = True
            # Give subsequent contract tests a fresh ordinary 100/minute window.
            run_logged([*compose, 'restart', 'backend'], env, 'stack-rate-reset.log')
            project.wait_healthy(compose, env)
            run_logged(['node', ROOT / 'node_modules/newman/bin/newman.js', 'run',
                        ROOT / 'server/docs/postman/LR5.postman_collection.json',
                        '-e', ROOT / 'server/docs/postman/local.postman_environment.example.json',
                        '--env-var', 'baseUrl=http://127.0.0.1:18088', '--env-var', 'adminUsername=e2e-admin',
                        '--env-var', 'adminPassword=e2e-admin-password'], env, 'stack-postman.log', timeout=180)
            report['postman'] = True
            assert http(base, '/login')[0] == 200
            for route in ('/.env', '/server/.env', '/.runtime/admin-credentials.json', '/students.json', '/missing.js'):
                try:
                    http(base, route)
                    raise AssertionError(f'Private/missing route was served: {route}')
                except urllib.error.HTTPError as error:
                    assert error.code == 404, (route, error.code)
                    error.close()
            assert http(base, '/forrest_logo.png')[2].get_content_type() == 'image/png'
            assert http(base, '/swagger-ui.html')[0] == 200
            assert len(json.loads(http(base, '/v3/api-docs')[1])['paths']) > 0
            report['routing'] = True
            session = json.loads(http('http://127.0.0.1:18088', '/api/auth/login', 'POST',
                                      {'username': 'e2e-admin', 'password': 'e2e-admin-password'})[1])
            token = session['accessToken']
            before = json.loads(http('http://127.0.0.1:18088', '/api/students?limit=1', token=token)[1])['pagination']['total']
            identity = json.loads(http('http://127.0.0.1:18088', '/api/auth/me', token=token)[1])
            _, browser_cookies = frontend_auth(base, 'login', {'username': 'e2e-admin', 'password': env['E2E_ADMIN_PASSWORD']})
            assert '__Secure-lr5_refresh' not in browser_cookies
            # Stop/start preserves data in the test project's own temporary named volume.
            run_logged([*compose, 'stop'], env, 'stack-stop.log')
            run_logged([*compose, 'up', '-d'], env, 'stack-restart.log')
            project.wait_healthy(compose, env)
            after = json.loads(http('http://127.0.0.1:18088', '/api/students?limit=1', token=token)[1])['pagination']['total']
            assert before == after
            assert identity == json.loads(http('http://127.0.0.1:18088', '/api/auth/me', token=token)[1])
            assert 'e2e-admin' in http(base, '/profile', cookies=browser_cookies)[1].decode()
            restored, browser_cookies = frontend_auth(base, 'session', cookies=browser_cookies)
            assert restored['user']['username'] == 'e2e-admin' and restored['accessToken']
            assert '__Secure-lr5_refresh' not in browser_cookies
            report['restart_restores_frontend_session'] = True
            report['restart_preserves_data'] = True
            report['status'] = 'passed'
        finally:
            result = project.command([*compose, 'logs', '--no-color', '--tail', '100'],
                                     env=env, capture=True, cwd=ROOT, timeout=30)
            (LOGS / 'stack-services.log').write_text((result.stdout or '') + (result.stderr or ''), encoding='utf-8')
            result = project.command([*compose, 'down', '--volumes', '--remove-orphans'],
                                     env=env, capture=True, cwd=ROOT, timeout=60)
            report['cleanup'] = result.returncode == 0
            (LOGS / 'stack-result.json').write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
            if result.returncode:
                raise RuntimeError('Stack test cleanup failed.')
    print('PASS: Docker/Nginx stack, browser, Newman, routing and restart. Test services removed.')


if __name__ == '__main__':
    main()
