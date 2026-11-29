# Лабораторная 5 — AnalogJS

Frontend системы студентов перенесён с Angular SPA на AnalogJS 2.9.8
(Angular 22.3, TypeScript 6, Vite 7, Nitro 2, RxJS). Java Spring Boot,
EclipseLink/JPA и PostgreSQL остаются источником данных, авторизации и бизнес-правил.

## Запуск

```powershell
cd LR_5
.\start.cmd
```

Нужны Docker Desktop с Linux containers и Python 3.10+. Node и JDK для рабочего
запуска находятся в сборочных образах. Первая сборка скачивает зависимости.
Настройки — в приватном .env, пример — .env.example. Скрипт создаёт ключи и пароли
для чистой установки; существующие значения сохраняет. Начальные 122 студента
импортируются из students.json один раз. Одобренная ранее опечатка ФИО ИСУ 100097
исправляется только в импортируемой копии, оригинальный JSON не изменяется.

| Сервис | Адрес/имя |
|---|---|
| Сайт AnalogJS через Nginx | http://127.0.0.1:5502 |
| Java API для отладки | http://127.0.0.1:8083/api |
| Swagger | http://127.0.0.1:5502/swagger-ui.html |
| PostgreSQL | 127.0.0.1:55465, students_lr5 |
| Docker-проект | itmo-lr5 |
| ADMIN | admin; пароль в .runtime/admin-credentials.json |

ЛР5 использует отдельные ключи, порты, БД и Docker-тома. Рабочая БД хранится
в itmo-lr5_students_pgdata, серверные сессии — в itmo-lr5_frontend_sessions.
stop.cmd останавливает только ЛР5 и сохраняет данные; status.cmd показывает сервисы.

Для ручного запуска подготовь .env по примеру (ключи — Base64 от 32 случайных байт):

```powershell
docker compose up --build -d --wait
docker compose logs -f
docker compose stop
```

## Что реализовано

* Файловые страницы .page.ts, вложенные layouts и динамический /students/[id],
  где id — ИСУ. Существующие адреса, формы и скруглённый дизайн сохранены.
* SSR списка, досье, редактирования и профиля. Данные для списка и досье
  загружают .server.ts через Java API, а не браузер после пустой HTML-оболочки.
* Hydration передаёт только данные страницы и пользователя. JWT не попадают
  в HTML или Angular TransferState; автоматический HTTP transfer cache отключён.
* Серверный middleware проверяет пользователя через Java и перенаправляет
  анонимного посетителя на /login, USER с административной страницы — на /forbidden.
* Настоящие HTTP 404 для отсутствующих страниц/студентов, 403 для запрета,
  loading/error/empty состояния, повторная попытка при сбоях.
* Поиск, все восемь фильтров, сортировка, пагинация, CRUD и сохранение критериев.
  Три и более фильтра используют QUERY. URL списка отражает параметры для SSR/F5.
* Кеш данных на 15 секунд с ключом пользователя/роли/запроса. После записи кеш
  всех пользователей инвалидируется; ответ чтения, начатого до записи, не кешируется.
  X-Data-Cache показывает HIT/MISS. HTML и авторизация имеют private, no-store.

## SSR, JWT и несколько вкладок

Java выдаёт и проверяет JWT, хранит hash refresh и транзакционно выполняет ротацию.
Analog выступает frontend-посредником: проверяет пользователя через Java /me,
передаёт запросы и получает данные для рендеринга. Прямого доступа к БД у него нет.

Браузер получает непрозрачный __Host-lr5_session (Secure, HttpOnly, Path=/)
и __Secure-lr5_refresh (Secure, HttpOnly, SameSite=Strict, Path=/api/auth).
Access находится только в памяти Angular. Серверная сессия нужна потому,
что cookie с Path=/api/auth не приходит при HTTP-запросе страницы /students.
Файлы сессий зашифрованы AES-256-GCM отдельным FRONTEND_SESSION_SECRET,
не раздаются через HTTP и сохраняются между перезапусками. При входе ID меняется.

Все cookie POST защищены CSRF-токеном из /api/auth/csrf. CSRF привязан к сессии
и не меняется при параллельном чтении. Сервер последовательно обрабатывает запросы
одной сессии, используя последнюю refresh-ротацию, а не устаревшую cookie запроса.
В браузере используются Web Locks, общий refresh и BroadcastChannel для входа,
выхода и обновления таблицы. Каналы не передают JWT. Запоздалый ответ не может
восстановить очищенное состояние после выхода.

Сессии рассчитаны на один экземпляр Analog (как в Compose). Для нескольких
реплик потребуются общее хранилище и распределённая блокировка. Secure всегда
включён: локальный loopback HTTP проверяется Chrome; внешний адрес требует HTTPS.

## Структура

* frontend/src/app/pages — файловые маршруты, layouts, .server.ts и компоненты.
* frontend/src/app/core — AuthStore, stateless StudentsApi, StudentsStore и валидация.
* frontend/src/server/middleware — серверная защита и статусы страниц.
* frontend/src/server/routes — frontend API-посредник и healthcheck.
* frontend/src/server/utils — транспорт к Java, защищённые сессии, кеш и SSR load.
* server — Java API, миграции и серверные тесты.
* testing, tests — отдельные окружения и проверки; данные рабочей БД не используются.

## Проверка

```powershell
.\test.cmd
python -X utf8 testing/stack.py
```

Первая команда проверяет Java, Python, браузерные сценарии и Newman в отдельной
БД. Вторая — реальные Docker-образы, Nginx, SSR, кеш, cookie/CSRF, вкладки и restart.
Для локальных тестов нужны JDK 17+, Node/npm и Chrome. Логи — .runtime/testing/.
Итоговые результаты и сценарии ручной проверки — в [RUN.md](RUN.md).

Документация: [Analog routing](https://analogjs.org/docs/features/routing/overview),
[SSR](https://analogjs.org/docs/features/server/server-side-rendering),
[server load](https://analogjs.org/docs/features/data-fetching/server-side-data-fetching),
[middleware](https://analogjs.org/docs/features/routing/middleware).
