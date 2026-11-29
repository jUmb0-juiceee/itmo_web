package ru.itmo.students.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.util.ContentCachingResponseWrapper;
import java.io.IOException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** Authorization and current database reads always precede conditional responses. */
public class StudentEtagFilter extends OncePerRequestFilter {
    @Override protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/students")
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
                if (tag.equals(request.getHeader("If-None-Match"))) {
                    cached.resetBuffer();
                    cached.setStatus(304);
                }
            } catch (NoSuchAlgorithmException exception) { throw new ServletException(exception); }
        }
        cached.copyBodyToResponse();
    }
}
