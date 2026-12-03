# Авторизация LR_6: Java и frontend-посредник

Java выдаёт JWT, проверяет подпись, issuer/audience, срок, тип токена, владельца
и роль в БД. Java хранит SHA-256 refresh, транзакционно вращает токены и отзывает
их при logout. Пароли хешируются BCrypt со случайной солью.

Analog не выдаёт и не проверяет JWT. Он хранит refresh от имени браузера и
обращается к Java для входа, восстановления и отзыва. Браузер получает только
непрозрачный идентификатор в __Host-lr6_session: HttpOnly, Secure, SameSite=Strict,
Path=/. Refresh хранится единожды в зашифрованном AES-256-GCM файле вместе со
сроком, полученным от Java. Access и user не сохраняются в файлах. Во frontend
access находится только в памяти AuthStore; серверный access — во временной
памяти Analog. В HTML и TransferState токенов нет.

При входе ID сессии меняется, прежний refresh отзывается, старый файл удаляется.
SSR и ротация не переустанавливают cookie; абсолютный срок vault ограничен
сроком cookie, заданным при входе. Refresh-401 удаляет файл и память, а
сериализованный auth-запрос удаляет cookie. При SSR cookie очищает bootstrap
после редиректа: запоздалый SSR-ответ не должен стереть cookie нового аккаунта.
Сетевой сбой и 503 не удаляют сессию.
При logout Java отзывает refresh, Analog удаляет файл и cookie. Срок cookie
согласован с until записи и сроком refresh Java. Очистка раз в минуту удаляет
истёкшие/повреждённые записи и осиротевшие временные файлы. Анонимный CSRF
не создаёт файлов. Старые browser refresh-cookie удаляются при обращении к auth.

Все POST /api/auth/* frontend защищены CSRF: подписанный токен связан с ID,
передаётся в HttpOnly Strict cookie и X-XSRF-TOKEN; проверяется Origin.
GET csrf не допускает cross-site запросы. Analog отдельно выполняет Java CSRF-
контракт при обращениях к Java. Java API напрямую сохраняет свой cookie-контракт
и коллекцию Postman. Frontend endpoint /auth/session восстанавливает access
в памяти после F5; guards и защищённые запросы ждут его завершения.

Запросы одной сессии сериализуются на Analog, чтобы не вращать один refresh
из нескольких вкладок. В Angular shareReplay объединяет параллельный refresh,
Web Locks сериализует auth-запросы между вкладками, BroadcastChannel уведомляет
о входе и выходе без передачи JWT. Счётчик поколений не принимает запоздалый
ответ старого пользователя. При сетевом сбое logout можно повторить.

Серверный SSR-контекст содержит Promise проверки /auth/me, общий для middleware
и внутреннего load, но живущий лишь один HTTP-запрос. Проверка ролей централизована
в access-rules.ts; Java дополнительно проверяет полномочия независимо от frontend.

Решение рассчитано на один экземпляр Analog в Compose. Для нескольких реплик
потребуются общее хранилище/блокировка. При внешнем развёртывании нужен HTTPS.
Ранее выданный access остаётся действительным до exp; blacklist access не введён.

Тесты: AuthApiIT, FrontendContractIT, ClientAddressTest, tests/server/session.test.cjs,
Playwright и Newman. Актуальные результаты — [RUN.md](../../RUN.md).
