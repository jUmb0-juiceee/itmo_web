"""Real normal-limit regression; called only inside the isolated stack test."""
import base64
import hashlib
import hmac
import json
import os
import subprocess
import time
import urllib.error
import urllib.request

JAVA = 'http://127.0.0.1:18098'
FRONT = 'http://127.0.0.1:15514'


def signed(ip, method, path):
    timestamp = str(int(time.time() * 1000))
    payload = '\n'.join((timestamp, ip, method, path)).encode()
    signature = hmac.new(base64.b64decode(os.environ['FRONTEND_SESSION_SECRET']), payload, hashlib.sha256).hexdigest()
    return {'X-LR6-Client-IP': ip, 'X-LR6-Timestamp': timestamp, 'X-LR6-Signature': signature}


def request(base, path, headers=None, data=None):
    method = 'POST' if data is not None else 'GET'
    req = urllib.request.Request(base + path, headers=headers or {}, method=method,
                                 data=json.dumps(data).encode() if data is not None else None)
    try:
        response = urllib.request.urlopen(req, timeout=20)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        return response.code, response.read(), response.headers


def main():
    assert os.environ['COMPOSE_PROJECT_NAME'] == 'itmo-lr6-stack-tests'
    assert os.environ['RATE_LIMIT_MAX_REQUESTS'] == '100'
    setup_ip = '198.51.100.240'
    status, body, _ = request(JAVA, '/api/auth/csrf', signed(setup_ip, 'GET', '/api/auth/csrf'))
    assert status == 200
    csrf = json.loads(body)['token']
    headers = signed(setup_ip, 'POST', '/api/auth/login')
    headers.update({'Content-Type': 'application/json', 'X-XSRF-TOKEN': csrf, 'Cookie': '__Secure-lr6_csrf=' + csrf})
    status, body, _ = request(JAVA, '/api/auth/login', headers,
                              {'username': 'e2e-admin', 'password': os.environ['E2E_ADMIN_PASSWORD']})
    assert status == 200, status
    token = json.loads(body)['accessToken']
    # An external caller cannot choose their rate-limit bucket using forwarded headers.
    for index in range(100):
        status, _, _ = request(FRONT, '/api/students?limit=1',
                               {'Authorization': 'Bearer ' + token, 'X-Forwarded-For': f'203.0.113.{index % 200 + 1}'})
        assert status == 200, (index, status)
    status, _, headers = request(FRONT, '/api/students?limit=1', {'Authorization': 'Bearer ' + token,
                                  'X-Forwarded-For': '192.0.2.123'})
    assert status == 429 and int(headers['Retry-After']) > 0, (status, headers)
    # A second TCP origin through the same Nginx must remain usable. This catches
    # accidentally signing the Nginx/Analog container address for every visitor.
    program = "const r=await fetch('http://edge/api/students?limit=1',{headers:{Authorization:" + json.dumps('Bearer ' + token) + "}});console.log(r.status);"
    second = subprocess.run(['docker', 'exec', '-i', 'itmo-lr6-stack-tests-frontend-1', 'node', '--input-type=module'],
                             input=program, text=True, capture_output=True, timeout=30, check=True)
    assert second.stdout.strip() == '200', ('second Nginx client shares limit', second.stdout)
    # Genuine independent addresses signed by the private frontend have separate buckets.
    for _ in range(100):
        assert request(JAVA, '/api/auth/csrf', signed('198.51.100.1', 'GET', '/api/auth/csrf'))[0] == 200
    assert request(JAVA, '/api/auth/csrf', signed('198.51.100.1', 'GET', '/api/auth/csrf'))[0] == 429
    assert request(JAVA, '/api/auth/csrf', signed('198.51.100.2', 'GET', '/api/auth/csrf'))[0] == 200
    for _ in range(100):
        headers = signed('198.51.100.3', 'GET', '/api/students')
        headers['Authorization'] = 'Bearer invalid-token'
        assert request(JAVA, '/api/students', headers)[0] == 401
    assert request(JAVA, '/api/students', signed('198.51.100.3', 'GET', '/api/students'))[0] == 429
    assert request(JAVA, '/api/students', signed('198.51.100.4', 'GET', '/api/students'))[0] == 401
    print('PASS: real 100/minute limit, two independent TCP clients through Nginx, independent signed IPs, forged X-Forwarded-For blocked, Retry-After preserved.')


if __name__ == '__main__':
    main()
