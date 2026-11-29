# Авторизация ЛР5 и SSR

AnalogJS использует серверную сессию __Host-lr5_session (Secure, HttpOnly,
Path=/). Cookie содержит только случайный ID; JWT зашифрованы AES-256-GCM
в отдельном серверном томе. Java проверяет JWT, роли и выполняет ротацию.
В HTML/TransferState нет JWT: передаются только данные пользователя и страницы.

Сервер последовательно обрабатывает запросы одной сессии и использует актуальный
refresh из хранилища, поэтому вкладки не пытаются вращать устаревшую cookie.
CSRF привязан к ID сессии и стабилен при параллельном чтении. При входе ID меняется.
POST /api/auth/session восстанавливает браузерный access из серверной сессии
с CSRF-проверкой; это frontend endpoint, не новая бизнес-логика Java.
Web Locks и BroadcastChannel синхронизируют вкладки без передачи JWT.
Выход удаляет cookie, отзывает refresh в Java и очищает состояние всех вкладок.

Ниже — базовые свойства Java-контракта, сохранённые из ЛР4.

В браузере access JWT хранится только в памяти AuthStore, refresh — только в cookie
__Secure-lr5_refresh: HttpOnly, Secure, SameSite=Strict, Path=/api/auth,
без Domain, с Max-Age согласно сроку refresh. Refresh никогда не передаётся
в JSON запросов/ответов. Старый DTO RefreshRequest удалён.

| Метод | URL | Контракт |
|---|---|---|
| GET | /api/auth/csrf | JSON token и CSRF-cookie |
| POST | /api/auth/register | JSON username/email/password + CSRF |
| POST | /api/auth/login | JSON username/password + CSRF |
| POST | /api/auth/refresh | Без тела, refresh-cookie + CSRF |
| POST | /api/auth/logout | Без тела, refresh-cookie + CSRF |
| GET | /api/auth/me | Authorization: Bearer access JWT |

Login/refresh возвращают accessToken, tokenType, expiresIn, refreshExpiresIn и user.
В БД хранится SHA-256 refresh, не сам JWT. Сервер проверяет подпись, назначение,
issuer/audience, срок, hash, отзыв и владельца. Ротация блокирует старую запись,
отзывает её и создаёт замену транзакционно. Два запроса с одним refresh не проходят.

При старте Angular удаляет старую sessionStorage-запись и восстанавливает сессию
через cookie; Guards ждут восстановления и подтверждают актуальную роль через /me.
После перехода со старой версии нужно войти один раз. Далее F5 не требует входа.
JWT не сохраняются ни в sessionStorage, ни в localStorage.
При ошибке сети доступна повторная попытка, отказ 401 завершает сессию.

Параллельные 401 используют общий refresh через shareReplay. HttpBackend исключает
рекурсию interceptor. Web Locks сериализует cookie-запросы между вкладками без
передачи или сохранения JWT. Если Web Locks недоступен, остаются single-flight
внутри вкладки и очередь сессии на сервере Analog. Java дополнительно запрещает
повторное использование refresh.

Logout ждёт начатое обновление, отзывает refresh на сервере и удаляет cookie
с теми же атрибутами и Max-Age=0. Access очищается из памяти после успешного ответа.
При сетевой ошибке интерфейс показывает ошибку и позволяет повторить выход.
Истёкшая/отозванная cookie тоже удаляется при logout. Ранее выданный access
действует до exp; blacklist access не используется.

## CSRF и CORS

Все POST /api/auth/* требуют X-XSRF-TOKEN из GET /api/auth/csrf и CSRF-cookie.
CookieCsrfTokenRepository использует HttpOnly Secure SameSite=Strict cookie
с Path=/api/auth. Значение заголовка должно совпадать с cookie.
CORS разрешает credentials только явно перечисленным origins. Чужой сайт
не может прочитать JSON CSRF. Запрос без CSRF получает 403, без попытки refresh.
Студенты доступны только с Bearer JWT: refresh-cookie не авторизует /api/students
и не отправляется браузером за пределы /api/auth.

Secure всегда включён. Локальный HTTP на loopback проверяется в Chrome,
для внешнего развёртывания нужен HTTPS. Safari требует HTTPS и для этого случая.

## Роли и пароли

Регистрация создаёт USER; ADMIN изменяет студентов, USER читает. Права проверяются
в Guards, HTTP security configuration и Java-сервисах, роль берётся из БД.
Пароли хешируются BCrypt со случайной солью, параметры и соль включены в hash.
Первый ADMIN создаётся однократно bootstrap без изменения существующих аккаунтов.
db.cmd --users показывает параметры BCrypt и соль без полного hash.
.env и .runtime исключены из Git.

Проверки: AuthApiIT, StudentHttpIT, tests/angular/checkpoint.spec.cjs,
Swagger и коллекция Postman. Все используют cookie/CSRF-контракт.

Основания: [Spring Security CSRF](https://docs.spring.io/spring-security/reference/servlet/exploits/csrf.html),
[MDN Cookies](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Cookies).
