package ru.itmo.students.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;
import ru.itmo.students.dto.ApiError;
import java.io.IOException;
import java.util.Map;

public class RateLimitFilter extends OncePerRequestFilter {
    private final IpRateLimiter limiter;
    private final ApiErrorWriter errors;
    private final ClientAddress addresses;

    public RateLimitFilter(IpRateLimiter limiter, ApiErrorWriter errors) {
        this(limiter, errors, new ClientAddress(""));
    }
    public RateLimitFilter(IpRateLimiter limiter, ApiErrorWriter errors, ClientAddress addresses) {
        this.limiter = limiter;
        this.errors = errors;
        this.addresses = addresses;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) { return request.getMethod().equals("OPTIONS"); }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        long retryAfter = limiter.check(addresses.resolve(request));
        if (retryAfter > 0) {
            response.setHeader("Retry-After", Long.toString(retryAfter));
            errors.write(response, 429, new ApiError("Превышен лимит запросов", Map.of("retry_after", retryAfter)));
            return;
        }
        chain.doFilter(request, response);
    }
}
