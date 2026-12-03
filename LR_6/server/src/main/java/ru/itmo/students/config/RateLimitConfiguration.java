package ru.itmo.students.config;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import ru.itmo.students.web.*;
import org.springframework.beans.factory.annotation.Value;

@Configuration
@EnableConfigurationProperties(RateLimitProperties.class)
public class RateLimitConfiguration {
    @Bean
    public FilterRegistrationBean<StudentEtagFilter> studentEtagFilter() {
        var filter = new FilterRegistrationBean<>(new StudentEtagFilter());
        filter.addUrlPatterns("/api/students", "/api/students/*");
        filter.setOrder(-80);
        return filter;
    }
    @Bean
    public IpRateLimiter ipRateLimiter(RateLimitProperties properties) {
        return new IpRateLimiter(properties.maxRequests(), properties.window(), System::nanoTime);
    }

    @Bean
    public FilterRegistrationBean<RateLimitFilter> rateLimitFilter(IpRateLimiter limiter, ApiErrorWriter errors,
            @Value("${PROXY_HMAC_SECRET:}") String secret) {
        var registration = new FilterRegistrationBean<>(new RateLimitFilter(limiter, errors, new ClientAddress(secret)));
        registration.addUrlPatterns("/api/*");
        registration.setOrder(-110); // Before Spring Security (-100), including invalid/absent JWTs.
        return registration;
    }
}
