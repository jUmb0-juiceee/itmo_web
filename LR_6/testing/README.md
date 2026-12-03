> LR_6: настройки изолированы на этапе 1. Приложение и тесты ещё не запускались; сведения о проверках унаследованного кода относятся к LR_5. Актуальное состояние — корневой RUN.md.

# Отдельное тестовое окружение ЛР6

Полный прогон: test.cmd. Нужны Docker Desktop, Python 3.10+, JDK 17+, Node/npm
и Chrome. Проект itmo-lr6-tests использует PostgreSQL 55476, Java 18097,
Analog 15513. БД students_lr6_test временная; рабочая .env не читается.
Java, Python и node:test для серверной сессии проверяются один раз, затем выполняются браузерные сценарии
и Newman. Результат: .runtime/testing/result.json. Очистка выполняется в finally.

Docker-проверка: python -X utf8 testing/stack.py. Тот же корневой Compose,
отдельный проект itmo-lr6-stack-tests, PostgreSQL 55477, Java 18098,
Analog/Nginx 15514. Проверяются первый импорт, SSR, кеш, cookie/CSRF, вкладки,
Newman и сохранность после stop/up. Его собственные тома БД/сессий удаляются
в конце. Результат: .runtime/testing/stack-result.json, детали — stack-*.log.

После браузерных сценариев backend переключается на обычные 100/minute/IP.
testing/rate_limit.py проверяет реальный предел, независимые подписанные IP,
подделку X-Forwarded-For и Retry-After. Перед Newman backend перезапускается,
чтобы начать чистое окно лимита. Newman также проходит с лимитом 100, а не 10000.

Newman проверяет Java API напрямую, браузер — полный frontend.
Оба прогона запускаются последовательно с общим lock. Порты и JAVA_HOME
переопределяются через testing/.env по примеру; рабочие реквизиты БД не принимаются.
