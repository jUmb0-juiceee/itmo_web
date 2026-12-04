"""Manage the LR6 Docker stack and provide helpers for isolated local tests."""
from pathlib import Path
import argparse
import base64
import ctypes
import hashlib
import json
import os
import re
import secrets
import shutil
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / 'server'
RUNTIME = ROOT / '.runtime'
ENV_FILE = ROOT / '.env'
COMPOSE_FILE = ROOT / 'docker-compose.yml'
STATE_FILE = RUNTIME / 'processes.json'
IMPORT_MARKER = RUNTIME / 'import-completed.json'
JAR = SERVER / 'target/students-server-0.1.0-SNAPSHOT.jar'
PROJECT = 'itmo-lr6'


def read_env(path=None):
    path = path or ENV_FILE
    settings = {}
    for line in path.read_text(encoding='utf-8-sig').splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        key, separator, value = line.partition('=')
        if not separator or not re.fullmatch(r'[A-Z][A-Z0-9_]*', key.strip()):
            raise ValueError('Invalid entry in the local .env file')
        key, value = key.strip(), value.strip()
        if key in settings:
            raise ValueError(f'Duplicate .env key: {key}')
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ('"', "'"):
            value = value[1:-1]
        settings[key] = value
    return settings


def update_env(key, value):
    lines = ENV_FILE.read_text(encoding='utf-8').splitlines()
    result = []
    found = False
    for line in lines:
        if line.partition('=')[0].strip() == key:
            result.append(f'{key}={value}')
            found = True
        else:
            result.append(line)
    if not found:
        result.append(f'{key}={value}')
    ENV_FILE.write_text('\n'.join(result) + '\n', encoding='utf-8')


def command(args, *, env=None, timeout=None, capture=False, cwd=SERVER):
    args = [str(arg) for arg in args]
    process = subprocess.Popen(args, cwd=cwd, env=env, stdout=subprocess.PIPE if capture else None,
                               stderr=subprocess.PIPE if capture else None, text=True,
                               encoding='utf-8', errors='replace',
                               creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
    record = identity(process.pid)
    try:
        output, error = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        if os.name == 'nt' and owned(record):
            # Kill the timed-out CLI and its plugin children, not Docker Desktop/the engine.
            subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'], capture_output=True, timeout=10,
                           creationflags=subprocess.CREATE_NO_WINDOW)
        else:
            process.kill()
        process.communicate(timeout=10)
        raise
    return subprocess.CompletedProcess(args, process.returncode, output, error)


def find_java(settings=None):
    candidates = []
    for value in ((settings or {}).get('JAVA_HOME'), os.environ.get('JAVA_HOME')):
        if value:
            candidates.append(Path(value))
    binary = shutil.which('javac')
    if binary:
        candidates.append(Path(binary).resolve().parent.parent)
    for base, pattern in [('C:/Program Files/JetBrains', '*/jbr'),
                          ('C:/Program Files/Java', 'jdk*'),
                          ('C:/Program Files/Eclipse Adoptium', 'jdk*')]:
        if Path(base).exists():
            candidates.extend(Path(base).glob(pattern))
    for candidate in candidates:
        compiler = candidate / 'bin' / ('javac.exe' if os.name == 'nt' else 'javac')
        if compiler.is_file():
            result = command([compiler, '-version'], timeout=10, capture=True)
            version = re.search(r'javac (\d+)', result.stdout + result.stderr)
            if result.returncode == 0 and version and int(version.group(1)) >= 17:
                return candidate.resolve()
    raise RuntimeError('JDK 17+ was not found. For local tests, set JAVA_HOME in testing/.env.')


def free_port(preferred):
    for port in range(preferred, preferred + 30):
        if port_available(port):
            return port
    raise RuntimeError(f'No free local port near {preferred}')


def port_available(port):
    try:
        with socket.socket() as sock:
            if os.name == 'nt':
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
            sock.bind(('127.0.0.1', port))
        return True
    except OSError:
        return False


def setup():
    RUNTIME.mkdir(exist_ok=True)
    if not ENV_FILE.exists() and (SERVER / '.env').exists():
        shutil.copy2(SERVER / '.env', ENV_FILE)
        print('Existing configuration migrated from server/.env; secrets preserved.', flush=True)
    if ENV_FILE.exists():
        settings = read_env()
        print('Local configuration exists; passwords and keys were preserved.', flush=True)
        return settings
    db_port, api_port, web_port = free_port(55475), free_port(8084), free_port(5503)
    password = secrets.token_urlsafe(24)
    settings = {
        'COMPOSE_PROJECT_NAME': PROJECT,
        'DB_NAME': 'students_lr6', 'DB_USER': 'students_lr6', 'DB_PASSWORD': secrets.token_urlsafe(24),
        'DB_PORT': str(db_port), 'DB_URL': f'jdbc:postgresql://127.0.0.1:{db_port}/students_lr6',
        'SERVER_PORT': str(api_port), 'FRONTEND_PORT': str(web_port),
        'JWT_SECRET': base64.b64encode(secrets.token_bytes(32)).decode(),
        'FRONTEND_SESSION_SECRET': base64.b64encode(secrets.token_bytes(32)).decode(),
        'JWT_ISSUER': 'students-server-lr6', 'JWT_ACCESS_TTL': '15m', 'JWT_REFRESH_TTL': '7d',
        'CORS_ALLOWED_ORIGINS': f'http://127.0.0.1:{web_port},http://localhost:{web_port}',
        'BOOTSTRAP_ADMIN_ENABLED': 'true', 'BOOTSTRAP_ADMIN_USERNAME': 'admin',
        'BOOTSTRAP_ADMIN_EMAIL': 'admin@local.test', 'BOOTSTRAP_ADMIN_PASSWORD': password,
        'RATE_LIMIT_MAX_REQUESTS': '100', 'JPA_LOG_LEVEL': 'WARNING', 'APP_LOG_LEVEL': 'INFO',
    }
    ENV_FILE.write_text('# Local configuration. Do not commit this file.\n' +
                        '\n'.join(f'{key}={value}' for key, value in settings.items()) + '\n', encoding='utf-8')
    (RUNTIME / 'admin-credentials.json').write_text(json.dumps({
        'username': 'admin', 'password': password, 'email': 'admin@local.test',
        'loginUrl': f'http://127.0.0.1:{web_port}/login'
    }, indent=2) + '\n', encoding='utf-8')
    print('Docker configuration created.', flush=True)
    print('Admin credentials: LR_6/.runtime/admin-credentials.json (not printed to the console).', flush=True)
    return settings


def child_environment(settings):
    env = os.environ.copy()
    env.update(settings)
    java = find_java(settings)
    env['JAVA_HOME'] = str(java)
    env['PATH'] = str(java / 'bin') + os.pathsep + env.get('PATH', '')
    env['PYTHONUTF8'] = '1'
    env['DEBUG'] = 'false'
    env['SERVER_ADDRESS'] = '127.0.0.1'
    return env


def compose(settings, *args, capture=False, timeout=180):
    if settings.get('COMPOSE_PROJECT_NAME', PROJECT) != PROJECT:
        raise RuntimeError('This launcher only manages the itmo-lr6 Compose project.')
    return command(['docker', 'compose', '--project-name', PROJECT, '--env-file', ENV_FILE,
                    '-f', COMPOSE_FILE, *args], env={**os.environ, **settings},
                   capture=capture, timeout=timeout)


def ensure_docker():
    if not shutil.which('docker'):
        raise RuntimeError('Docker Desktop is not installed or docker is not on PATH.')
    deadline = time.monotonic() + 150
    attempted = False
    while time.monotonic() < deadline:
        try:
            result = command(['docker', 'info', '--format', '{{.ServerVersion}}'], capture=True, timeout=8)
            if result.returncode == 0:
                print('Docker engine is ready.', flush=True)
                return
        except subprocess.TimeoutExpired:
            pass
        if not attempted:
            print('Starting Docker Desktop; waiting for the engine...', flush=True)
            command(['docker', 'desktop', 'start', '--detach'], capture=True, timeout=25)
            attempted = True
        time.sleep(2)
    raise RuntimeError('Docker did not become ready. Open Docker Desktop and retry start.cmd.')


def wait_healthy(prefix, env, services=('postgres', 'backend', 'frontend', 'edge'), timeout=180):
    """Poll real container health instead of relying on Compose's Windows event wait."""
    deadline = time.monotonic() + timeout
    while True:
        result = command([*prefix, 'ps', '--format', 'json'], env=env, capture=True, timeout=20, cwd=ROOT)
        output = (result.stdout or '').strip()
        rows = json.loads(output) if output.startswith('[') else [json.loads(line) for line in output.splitlines() if line]
        states = {row['Service']: row for row in rows}
        if all(states.get(name, {}).get('State') == 'running' and states.get(name, {}).get('Health') == 'healthy' for name in services):
            return
        if time.monotonic() >= deadline:
            raise RuntimeError('Containers did not become healthy; inspect docker compose logs.')
        time.sleep(2)


def up(settings):
    prefix = ['docker', 'compose', '--project-name', PROJECT, '--env-file', str(ENV_FILE), '-f', str(COMPOSE_FILE)]
    env = {**os.environ, **settings}
    try:
        result = command([*prefix, 'up', '-d'], env=env, timeout=90, capture=True)
        (RUNTIME / 'docker-start.log').write_text(result.stdout + result.stderr, encoding='utf-8')
        if result.returncode:
            lines = (result.stderr or result.stdout).strip().splitlines()
            detail = lines[-1] if lines else 'Docker Compose returned no diagnostic.'
            raise RuntimeError(f'Docker startup failed: {detail}\nDetails: .runtime/docker-start.log')
    except subprocess.TimeoutExpired:
        # Some Desktop/Compose versions leave the CLI waiting after services are ready.
        wait_healthy(prefix, env, timeout=0)
        return
    wait_healthy(prefix, env)


def identity(pid):
    if os.name == 'nt':
        from ctypes import wintypes
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.GetProcessTimes.argtypes = [wintypes.HANDLE] + [ctypes.POINTER(wintypes.FILETIME)] * 4
        kernel.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        handle = kernel.OpenProcess(0x1000, False, pid)
        if not handle:
            return None
        try:
            times = [wintypes.FILETIME() for _ in range(4)]
            size = wintypes.DWORD(32768)
            image = ctypes.create_unicode_buffer(size.value)
            if not kernel.GetProcessTimes(handle, *(ctypes.byref(value) for value in times)):
                return None
            if not kernel.QueryFullProcessImageNameW(handle, 0, image, ctypes.byref(size)):
                return None
            created = times[0].dwHighDateTime << 32 | times[0].dwLowDateTime
            return {'pid': pid, 'created': created, 'executable': image.value.casefold()}
        finally:
            kernel.CloseHandle(handle)
    try:
        return {'pid': pid, 'created': Path(f'/proc/{pid}/stat').read_text().split()[21],
                'executable': str(Path(f'/proc/{pid}/exe').resolve())}
    except OSError:
        return None


def owned(record):
    return bool(record and identity(record['pid']) == record)


def terminate(record):
    if owned(record):
        # The PID and creation time must match our stored process, never just its name.
        if os.name == 'nt':
            result = command(['taskkill', '/PID', str(record['pid']), '/F'], capture=True, timeout=10)
            if result.returncode != 0 and owned(record):
                raise RuntimeError(f'Could not stop owned process {record["pid"]}')
        else:
            import signal
            os.kill(record['pid'], signal.SIGTERM)


def read_state():
    return json.loads(STATE_FILE.read_text(encoding='utf-8')) if STATE_FILE.exists() else {}


def write_state(state):
    temporary = STATE_FILE.with_suffix('.tmp')
    temporary.write_text(json.dumps(state, indent=2) + '\n', encoding='utf-8')
    temporary.replace(STATE_FILE)


def spawn(args, env, log_name):
    with (RUNTIME / log_name).open('ab', buffering=0) as log:
        flags = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
        process = subprocess.Popen([str(arg) for arg in args], cwd=ROOT, env=env,
                                   stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                                   creationflags=flags, start_new_session=os.name != 'nt')
    record = identity(process.pid)
    if not record:
        raise RuntimeError(f'Could not record the new process; see {log_name}')
    return record


def wait_url(url, record, timeout, project_id=None):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not owned(record):
            raise RuntimeError('A service exited during startup; inspect LR_6/.runtime logs.')
        try:
            with urllib.request.urlopen(url, timeout=3) as response:
                if response.status == 200 and (project_id is None or response.headers.get('X-LR6-Project') == project_id):
                    return
        except urllib.error.HTTPError as error:
            error.close()
        except (OSError, urllib.error.URLError):
            pass
        time.sleep(.5)
    raise RuntimeError(f'Startup timeout: {url}; inspect LR_6/.runtime logs.')


def prepare_import():
    source = ROOT / 'students.json'
    rows = json.loads(source.read_text(encoding='utf-8'))
    corrected = []
    for row in rows:
        if row.get('isu') == 100097 and row.get('fio') == '\u0428\u0435\u0441\u0442akov \u0418\u043b\u044c\u044f \u0410\u043b\u0435\u043a\u0441\u0430\u043d\u0434\u0440\u043e\u0432\u0438\u0447':
            row['fio'] = '\u0428\u0435\u0441\u0442\u0430\u043a\u043e\u0432 \u0418\u043b\u044c\u044f \u0410\u043b\u0435\u043a\u0441\u0430\u043d\u0434\u0440\u043e\u0432\u0438\u0447'
            corrected.append(100097)
    destination = RUNTIME / 'students.initial.json'
    destination.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    (RUNTIME / 'import-source.json').write_text(json.dumps({
        'source': str(source), 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
        'rows': len(rows), 'correctedIsu': corrected,
        'note': 'The FIO correction was explicitly approved by the user. Original JSON is unchanged.'
    }, indent=2) + '\n', encoding='utf-8')
    return destination


def needs_build():
    if not JAR.exists():
        return True
    inputs = [SERVER / 'pom.xml', *[path for path in (SERVER / 'src/main').rglob('*') if path.is_file()]]
    return any(path.stat().st_mtime > JAR.stat().st_mtime for path in inputs)


def ensure_frontend_dependencies(env):
    frontend = ROOT / 'frontend'
    lockfile = frontend / 'package-lock.json'
    lock_hash = hashlib.sha256(lockfile.read_bytes()).hexdigest()
    dependencies_marker = RUNTIME / 'frontend-dependencies.sha256'
    if (not (frontend / 'node_modules/vite/bin/vite.js').is_file()
            or not dependencies_marker.exists() or dependencies_marker.read_text().strip() != lock_hash):
        print('Installing Angular dependencies; log: .runtime/frontend-install.log', flush=True)
        with (RUNTIME / 'frontend-install.log').open('w', encoding='utf-8') as log:
            result = subprocess.run(['cmd', '/c', 'npm', 'ci', '--no-audit', '--no-fund'],
                                    cwd=frontend, env=env, stdout=log, stderr=subprocess.STDOUT)
        if result.returncode:
            raise RuntimeError('Angular dependency installation failed; see frontend-install.log.')
        dependencies_marker.write_text(lock_hash + '\n')


def build_frontend(env):
    ensure_frontend_dependencies(env)
    frontend = ROOT / 'frontend'
    inputs = [frontend / name for name in ('vite.config.ts', 'index.html', 'tsconfig.json', 'tsconfig.app.json', 'package.json', 'package-lock.json')]
    inputs += [path for folder in ('src', 'public') for path in (frontend / folder).rglob('*') if path.is_file()]
    digest = hashlib.sha256()
    for path in sorted(inputs):
        digest.update(str(path.relative_to(frontend)).encode())
        digest.update(path.read_bytes())
    fingerprint = digest.hexdigest()
    build_marker = RUNTIME / 'frontend-build.sha256'
    if ((frontend / 'dist/analog/server/index.mjs').is_file() and build_marker.exists()
            and build_marker.read_text().strip() == fingerprint):
        return
    print('Building AnalogJS; log: .runtime/frontend-build.log', flush=True)
    with (RUNTIME / 'frontend-build.log').open('w', encoding='utf-8') as log:
        result = subprocess.run(['cmd', '/c', 'npm', 'run', 'build'], cwd=frontend, env=env,
                                stdout=log, stderr=subprocess.STDOUT)
    if result.returncode:
        raise RuntimeError('AnalogJS build failed; see .runtime/frontend-build.log.')
    build_marker.write_text(fingerprint + '\n')


def start(no_browser=False):
    settings = setup()
    ensure_docker()
    import_dir = RUNTIME / 'import'
    import_dir.mkdir(exist_ok=True)
    # Only non-secret seed data/report live here; the container runs as UID 10001.
    if os.name != 'nt':
        import_dir.chmod(0o777)
    importing = not IMPORT_MARKER.exists()
    if importing:
        shutil.copy2(prepare_import(), import_dir / 'students.initial.json')
    settings['IMPORT_STUDENTS_ENABLED'] = str(importing).lower()
    print('Building Docker images; the first build downloads tools and dependencies.', flush=True)
    print('Progress: .runtime/docker-build.log', flush=True)
    with (RUNTIME / 'docker-build.log').open('w', encoding='utf-8') as log:
        process = subprocess.Popen(['docker', 'compose', '--project-name', PROJECT,
                                 '--env-file', str(ENV_FILE), '-f', str(COMPOSE_FILE),
                                 'build', '--progress=plain'], cwd=ROOT,
                                env={**os.environ, **settings}, stdout=log, stderr=subprocess.STDOUT,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
        record = identity(process.pid)
        deadline = time.monotonic() + 1800
        while process.poll() is None:
            try:
                process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                if time.monotonic() >= deadline:
                    terminate(record)
                    raise RuntimeError('Docker build timed out; see .runtime/docker-build.log.')
                print('Docker build is still running; progress is in .runtime/docker-build.log.', flush=True)
    if process.returncode:
        raise RuntimeError('Docker build failed; see .runtime/docker-build.log. Existing data was preserved.')
    # Release host ports only after a successful build; unrelated processes are never stopped.
    state = read_state()
    for key in ('frontend', 'backend'):
        terminate(state.get(key))
    write_state({})
    up(settings)
    if importing:
        report = json.loads((import_dir / 'report.json').read_text(encoding='utf-8'))
        IMPORT_MARKER.write_text(json.dumps(report, indent=2) + '\n', encoding='utf-8')
        print(f'Students imported: {report["imported"]}; already present: {report["existing"]}.', flush=True)
    if settings.get('BOOTSTRAP_ADMIN_ENABLED') == 'true':
        update_env('BOOTSTRAP_ADMIN_ENABLED', 'false')
        update_env('BOOTSTRAP_ADMIN_PASSWORD', '')
    if importing or settings.get('BOOTSTRAP_ADMIN_ENABLED') == 'true':
        # Remove one-time bootstrap credentials/import from the running container too.
        settings = read_env()
        settings['IMPORT_STUDENTS_ENABLED'] = 'false'
        up(settings)
    url = f'http://127.0.0.1:{settings["FRONTEND_PORT"]}/'
    print(f'READY: {url}', flush=True)
    print(f'Swagger: {url}swagger-ui.html', flush=True)
    print('Admin credentials: .runtime/admin-credentials.json', flush=True)
    print('Stop with stop.cmd. Database data is preserved.', flush=True)
    if not no_browser:
        webbrowser.open(url)


def stop():
    if not RUNTIME.exists():
        print('This project has not been started.')
        return
    state = read_state()
    for key in ('frontend', 'backend'):
        terminate(state.get(key))
    write_state({})
    if ENV_FILE.exists():
        result = compose(read_env(), 'stop', '-t', '15', capture=True, timeout=60)
        if result.returncode:
            print('Docker is unavailable or containers were already stopped.')
    print('Stopped LR_6. Database data and other projects were preserved.', flush=True)


def status():
    if ENV_FILE.exists():
        print('Compose project:', PROJECT)
        result = compose(read_env(), 'ps', capture=True, timeout=15)
        print(result.stdout.strip() or 'Containers are stopped or Docker is unavailable.')
    else:
        print('Run start.cmd to configure this project.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['setup', 'start', 'stop', 'status'])
    parser.add_argument('--no-browser', action='store_true')
    args = parser.parse_args()
    try:
        RUNTIME.mkdir(exist_ok=True)
        lock = None
        if args.action != 'status':
            lock = (RUNTIME / 'launcher.lock').open('a+b')
            if lock.tell() == 0:
                lock.write(b'0')
                lock.flush()
            lock.seek(0)
            if os.name == 'nt':
                import msvcrt
                try:
                    msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
                except OSError:
                    raise RuntimeError('Another LR_6 launcher is already working. Wait for it to finish.')
            else:
                import fcntl
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.action == 'setup': setup()
        elif args.action == 'start': start(args.no_browser)
        elif args.action == 'stop': stop()
        else: status()
    except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
        print(f'ERROR: {error}', file=sys.stderr, flush=True)
        sys.exit(1)
