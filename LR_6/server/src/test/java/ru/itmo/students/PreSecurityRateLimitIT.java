package ru.itmo.students;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties="app.rate-limit.max-requests=2")
@AutoConfigureMockMvc @ActiveProfiles("integration-test")
class PreSecurityRateLimitIT {
    @Autowired MockMvc mvc;
    @Test void invalidJwtAndAnonymousRequestsConsumeTheIpBudgetBeforeSecurity() throws Exception {
        for (int i=0;i<2;i++) mvc.perform(get("/api/students").header("Authorization","Bearer invalid-token")
                .with(request->{request.setRemoteAddr("198.51.100.215");return request;})).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/students").with(request->{request.setRemoteAddr("198.51.100.215");return request;}))
                .andExpect(status().isTooManyRequests()).andExpect(header().exists("Retry-After"));
        mvc.perform(options("/api/students").with(request->{request.setRemoteAddr("198.51.100.215");return request;}))
                .andExpect(status().isNoContent());
        mvc.perform(get("/api/students").with(request->{request.setRemoteAddr("198.51.100.216");return request;}))
                .andExpect(status().isUnauthorized());
    }
}
