package ru.itmo.students.controller;

import jakarta.validation.Valid;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import ru.itmo.students.dto.*;
import ru.itmo.students.service.AuthService;

@RestController
@RequestMapping(path = "/api/auth", produces = MediaType.APPLICATION_JSON_VALUE)
public class AuthController {
    public static final String COOKIE = "__Secure-lr5_refresh";
    private ResponseCookie cookie(String value, long seconds) {
        return ResponseCookie.from(COOKIE, value).httpOnly(true).secure(true).sameSite("Strict")
                .path("/api/auth").maxAge(seconds).build();
    }
    private ResponseEntity<TokenResponse> session(TokenResponse response) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header(HttpHeaders.SET_COOKIE, cookie(response.refreshToken(), response.refreshExpiresIn()).toString())
                .body(response);
    }
    @GetMapping("/csrf")
    public ResponseEntity<java.util.Map<String, String>> csrf(org.springframework.security.web.csrf.CsrfToken token) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(java.util.Map.of("token", token.getToken()));
    }

    private final AuthService auth;
    public AuthController(AuthService auth) { this.auth = auth; }

    @PostMapping("/register")
    public ResponseEntity<UserResponse> register(@Valid @RequestBody RegistrationRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).cacheControl(CacheControl.noStore()).body(auth.register(request));
    }
    @PostMapping("/login")
    public ResponseEntity<TokenResponse> login(@Valid @RequestBody LoginRequest request) {
        return session(auth.login(request));
    }
    @PostMapping("/refresh")
    public ResponseEntity<TokenResponse> refresh(@CookieValue(name = COOKIE, defaultValue = "") String refresh) {
        return session(auth.refresh(refresh));
    }
    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@CookieValue(name = COOKIE, defaultValue = "") String refresh) {
        try { if (!refresh.isBlank()) auth.logout(refresh); }
        catch (ru.itmo.students.exception.ApiException exception) {
            if (exception.status() != HttpStatus.UNAUTHORIZED) throw exception;
        }
        return ResponseEntity.noContent().cacheControl(CacheControl.noStore())
                .header(HttpHeaders.SET_COOKIE, cookie("", 0).toString()).build();
    }
    @GetMapping("/me")
    public ResponseEntity<UserResponse> me(@AuthenticationPrincipal Jwt jwt) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(auth.me(Long.parseLong(jwt.getSubject())));
    }
}
