package ru.itmo.students;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.*;
import com.fasterxml.jackson.databind.json.JsonMapper;
import ru.itmo.students.web.*;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import static org.assertj.core.api.Assertions.assertThat;

class ClientAddressTest {
    private final byte[] key = new byte[32];
    private MockHttpServletRequest signed(String ip) throws Exception {
        var request = new MockHttpServletRequest("GET", "/api/auth/csrf");
        request.setRemoteAddr("172.18.0.4");
        String timestamp = Long.toString(System.currentTimeMillis());
        var mac = Mac.getInstance("HmacSHA256"); mac.init(new SecretKeySpec(key, "HmacSHA256"));
        String value = String.join("\n", timestamp, ip, "GET", "/api/auth/csrf");
        request.addHeader("X-LR6-Client-IP", ip);request.addHeader("X-LR6-Timestamp", timestamp);
        request.addHeader("X-LR6-Signature", HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8))));
        return request;
    }
    @Test void normalHundredRequestLimitSeparatesSignedIpsAndRejectsSpoofing() throws Exception {
        var addresses = new ClientAddress(Base64.getEncoder().encodeToString(key));
        var filter = new RateLimitFilter(new IpRateLimiter(100, Duration.ofMinutes(1), System::nanoTime),
                new ApiErrorWriter(JsonMapper.builder().build()), addresses);
        for (int i = 0; i < 100; i++) {
            var response = new MockHttpServletResponse();filter.doFilter(signed("203.0.113.1"), response, new MockFilterChain());
            assertThat(response.getStatus()).isEqualTo(200);
        }
        var blocked = new MockHttpServletResponse();filter.doFilter(signed("203.0.113.1"), blocked, new MockFilterChain());
        assertThat(blocked.getStatus()).isEqualTo(429);assertThat(blocked.getHeader("Retry-After")).isNotBlank();
        var independent = new MockHttpServletResponse();filter.doFilter(signed("203.0.113.2"), independent, new MockFilterChain());
        assertThat(independent.getStatus()).isEqualTo(200);
        var forged = signed("203.0.113.3");forged.removeHeader("X-LR6-Signature");forged.addHeader("X-Forwarded-For", "203.0.113.3");
        assertThat(addresses.resolve(forged)).isEqualTo("172.18.0.4");
        var tampered = signed("203.0.113.3");tampered.setMethod("QUERY");
        assertThat(addresses.resolve(tampered)).isEqualTo("172.18.0.4");
        var expired = signed("203.0.113.3");expired.removeHeader("X-LR6-Timestamp");expired.addHeader("X-LR6-Timestamp", "1");
        assertThat(addresses.resolve(expired)).isEqualTo("172.18.0.4");
    }
}
