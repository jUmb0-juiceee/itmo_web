# Авторизация ЛР4: JWT, cookie и CSRF

Access JWT хранится только в памяти AuthStore. Refresh — только в cookie
__Secure-lr4_refresh: HttpOnly, Secure, SameSite=Strict, Path=/api/auth,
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
внутри вкладки и серверная защита от повторного использования refresh.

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
