package ru.itmo.students.web;

import jakarta.servlet.http.HttpServletRequest;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import java.util.HexFormat;

/** Ordinary forwarded headers are untrusted, including on the published Java port. */
public final class ClientAddress {
    private final byte[] secret;
    public ClientAddress(String encodedSecret) {
        secret = encodedSecret.isBlank() ? new byte[0] : Base64.getDecoder().decode(encodedSecret);
    }
    public String resolve(HttpServletRequest request) {
        if (secret.length < 32) return request.getRemoteAddr();
        try {
            String ip = request.getHeader("X-LR6-Client-IP");
            String timestamp = request.getHeader("X-LR6-Timestamp");
            String signature = request.getHeader("X-LR6-Signature");
            if (ip == null || !ip.matches("[0-9a-fA-F:.]{2,45}") || timestamp == null || signature == null
                    || Math.abs(System.currentTimeMillis() - Long.parseLong(timestamp)) > 30_000) return request.getRemoteAddr();
            String path = request.getRequestURI() + (request.getQueryString() == null ? "" : "?" + request.getQueryString());
            String payload = String.join("\n", timestamp, ip, request.getMethod(), path);
            var mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret, "HmacSHA256"));
            if (MessageDigest.isEqual(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)), HexFormat.of().parseHex(signature))) return ip;
        } catch (Exception ignored) { /* Malformed or unsigned claims use the real peer. */ }
        return request.getRemoteAddr();
    }
}
