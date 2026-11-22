# Отдельное тестовое окружение LR_4

Из каталога LR_4 в PowerShell:

```powershell
.\test.cmd
```

Понадобятся Docker Desktop с Linux containers, JDK 17+, Python 3.10+,
Node.js/npm и установленный Google Chrome. JDK обнаруживается автоматически;
при необходимости укажи JAVA_HOME в testing/.env. Обычный запуск приложения
через Docker не требует локальных JDK и Node.
При первом запуске нужны сеть для образа postgres:17, Maven и npm-зависимостей.

## Что запускается

| | Рабочее приложение | Тестовое окружение |
|---|---|---|
| Команда | start.cmd | test.cmd |
| Docker Compose проект | itmo-lr4 | itmo-lr4-tests |
| PostgreSQL | порт 55462, база students_lr4 | порт 55463, база students_lr4_test |
| Java API | порт 8082 в текущей настройке | порт 18084 |
| Frontend | порт 5501 | порт 15501 |
| Хранилище БД | постоянный том | временное tmpfs, пустое при новом контейнере |
| Конфигурация | .env | testing/.env.example + необязательный testing/.env |

Порты рабочего проекта могут отличаться: они заданы в его локальном .env.
Два окружения могут работать одновременно, если их порты не пересекаются.

Используется настоящий код server/src/main и тот же frontend. Отдельной копии
бизнес-логики нет. Java-тесты находятся в server/src/test, браузерные — tests/angular.

Последовательность test.cmd:

1. Проверить инструменты и свободные порты. Чужие процессы не останавливаются.
2. Запустить PostgreSQL из testing/compose.yaml и дождаться готовности.
3. Выполнить Maven verify: модульные и интеграционные тесты с профилем integration-test.
   Flyway создаёт настоящую схему из миграций в пустой тестовой БД.
4. Установить npm-зависимости по lockfile при первом запуске/изменении lockfile.
5. Запустить собранный Java JAR с тестовой БД и тестовым ADMIN e2e-admin.
   Пароль e2e-admin-password предназначен только для временного окружения.
6. Запустить Playwright в Chrome: интерфейс, HTTP-запросы к настоящему серверу,
   CRUD, роли и refresh. Статический сервер предоставляет только публичные файлы.
7. Остановить временный Java-сервер и удалить только тестовый Compose-проект.
   Перед очисткой также выполняется Postman/Newman на том же тестовом сервере.
   Тестовые данные не сохраняются. Python-проверки скриптов входят в запуск.

Обновляемая рабочая база и исходный students.json не используются. Пароль
PostgreSQL и JWT-ключ генерируются заново для каждого запуска, не печатаются
и не читаются из server/.env. TEST_DB_URL и DB_URL собираются скриптом:
перенаправлять их на произвольную базу через testing/.env нельзя.

## Полный Docker-стек через Nginx

```powershell
python -X utf8 testing/stack.py
```

Отдельный проект itmo-lr4-stack-tests использует те же Dockerfile и основной
docker-compose.yml, порты 55464/18086/15502 и базу students_lr4_stack_test.
Его собственный том нужен для проверки сохранности данных после остановки;
в конце контейнеры и этот том удаляются. Рабочая .env и рабочий том не используются.
Проверяются все Angular-сценарии, Newman через Nginx, SPA-ссылки, Swagger,
недоступность приватных файлов, сохранность записей и JWT после stop/up.
Отчёт — .runtime/testing/stack-result.json, подробности — stack-*.log.
Запускай после test.cmd --java-only, не одновременно: у прогонов общий lock.

## Другие режимы

```powershell
# Только проверить настройки и наличие инструментов, без Docker и тестов:
.\test.cmd --check

# Java-тесты с отдельным PostgreSQL, без браузера и npm:
.\test.cmd --java-only
```

Чтобы изменить порты, скопируй testing/.env.example в testing/.env и задай
TEST_DB_PORT, TEST_API_PORT, TEST_FRONTEND_PORT. Скрипт принимает только эти
параметры и JAVA_HOME. testing/.env исключён из Git; example включён.

## Результаты и демонстрация

Логи лежат в .runtime/testing/: java.log, browser.log, backend.log,
database.log, cleanup.log. Итог — result.json. При ошибке команда возвращает
ненулевой код и указывает лог. Скриншоты/отчёты Playwright — в test-results/.
Эти результаты исключены из Git. При штатном завершении и Ctrl+C скрипт
пытается освободить временные ресурсы; повторный запуск одновременно запрещён.

Для демонстрации запусти test.cmd и открой Docker Desktop: во время выполнения
виден отдельный проект itmo-lr4-tests. В java.log видно подключение Flyway к
students_lr4_test. После завершения покажи PASS и result.json; тестовый проект удаляется.

Если окно принудительно закрыли или компьютер выключился, очисти только тестовый
проект следующей командой из LR_4 (tmpfs-данные при остановке теряются):

```powershell
$env:TEST_DB_PASSWORD = 'cleanup-only'
docker compose --project-name itmo-lr4-tests --env-file testing/.env.example -f testing/compose.yaml down --volumes --remove-orphans
Remove-Item Env:TEST_DB_PASSWORD
```

Не заменяй имя проекта или файл Compose рабочими. Рабочий start.cmd/stop.cmd
не управляет тестовым проектом. При занятом порте проверь источник конфликта;
скрипт не подключается к уже запущенному серверу вместо своего.

Итог конкретного запуска смотри в .runtime/testing/result.json. Логи Python
и Newman сохраняются рядом в python.log и postman.log.
