package ru.itmo.students.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingResponseWrapper;
import org.springframework.http.HttpHeaders;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** Authorization and current database reads always precede conditional responses. */
public class StudentEtagFilter extends OncePerRequestFilter {
    @Override protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/students")
                || request.getRequestURI().equals("/api/students/export-snapshot")
                || !(request.getMethod().equals("GET") || request.getMethod().equals("QUERY"));
    }
    @Override protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        var cached = new ContentCachingResponseWrapper(response);
        chain.doFilter(request, cached);
        if (cached.getStatus() == 200) {
            try {
                String tag = "\"" + HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cached.getContentAsByteArray())) + "\"";
                cached.setHeader("ETag", tag);
                cached.setHeader("Cache-Control", "private, no-cache");
                var conditions = new HttpHeaders();
                String condition = request.getHeader(HttpHeaders.IF_NONE_MATCH);
                if (condition != null) conditions.set(HttpHeaders.IF_NONE_MATCH, condition);
                boolean matches = conditions.getIfNoneMatch().stream().anyMatch(value ->
                        value.equals("*") || value.replaceFirst("^W/", "").equals(tag));
                // QUERY is a conditional retrieval too (RFC 10008 section 2.6).
                if (matches) {
                    cached.resetBuffer();
                    cached.setStatus(304);
                }
            } catch (NoSuchAlgorithmException exception) { throw new ServletException(exception); }
        }
        cached.copyBodyToResponse();
    }
}
