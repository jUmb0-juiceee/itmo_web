# Отдельное тестовое окружение ЛР5

Полный прогон: test.cmd. Нужны Docker Desktop, Python 3.10+, JDK 17+, Node/npm
и Chrome. Проект itmo-lr5-tests использует PostgreSQL 55466, Java 18087,
Analog 15503. БД students_lr5_test временная; рабочая .env не читается.
Java, Python и node:test для серверной сессии проверяются один раз, затем выполняются браузерные сценарии
и Newman. Результат: .runtime/testing/result.json. Очистка выполняется в finally.

Docker-проверка: python -X utf8 testing/stack.py. Тот же корневой Compose,
отдельный проект itmo-lr5-stack-tests, PostgreSQL 55467, Java 18088,
Analog/Nginx 15504. Проверяются первый импорт, SSR, кеш, cookie/CSRF, вкладки,
Newman и сохранность после stop/up. Его собственные тома БД/сессий удаляются
в конце. Результат: .runtime/testing/stack-result.json, детали — stack-*.log.

После браузерных сценариев backend переключается на обычные 100/minute/IP.
testing/rate_limit.py проверяет реальный предел, независимые подписанные IP,
подделку X-Forwarded-For и Retry-After. Перед Newman backend перезапускается,
чтобы начать чистое окно лимита. Newman также проходит с лимитом 100, а не 10000.

Newman проверяет Java API напрямую, браузер — полный frontend.
Оба прогона запускаются последовательно с общим lock. Порты и JAVA_HOME
переопределяются через testing/.env по примеру; рабочие реквизиты БД не принимаются.
