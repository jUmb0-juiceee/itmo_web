package ru.itmo.students.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import ru.itmo.students.dto.StudentResponse;

import java.time.Instant;

@Component
public class StudentEventOutbox {
    private final EntityManager entityManager;
    private final ObjectMapper json;

    public StudentEventOutbox(EntityManager entityManager, ObjectMapper json) {
        this.entityManager = entityManager;
        this.json = json;
    }

    public void append(String action, StudentResponse before, StudentResponse after) {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        var event = new StudentEvent(action, authentication.getName(), Instant.now(), before, after);
        try {
            entityManager.createNativeQuery("INSERT INTO student_event_outbox(payload) VALUES (CAST(? AS jsonb))")
                    .setParameter(1, json.writeValueAsString(event))
                    .executeUpdate();
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Could not serialize student event", exception);
        }
    }

    private record StudentEvent(String action, String actor, Instant occurredAt,
                                StudentResponse before, StudentResponse after) {
    }
}
