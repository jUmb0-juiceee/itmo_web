package ru.itmo.students.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

@Component
@EnableScheduling
public class StudentEventDelivery {
    private final JdbcTemplate database;
    private final String endpoint;
    private final String secret;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();

    public StudentEventDelivery(JdbcTemplate database, @Value("${REALTIME_EVENT_URL:}") String endpoint,
                                @Value("${REALTIME_EVENT_SECRET:}") String secret) {
        this.database = database;
        this.endpoint = endpoint;
        this.secret = secret;
    }

    @Scheduled(fixedDelay = 1000)
    public void deliver() {
        if (endpoint.isBlank() || secret.isBlank()) return;
        var events = database.query("SELECT event_id, payload FROM student_event_outbox ORDER BY event_id LIMIT 20",
                (row, index) -> new OutboxEntry(row.getLong(1), row.getString(2)));
        for (var event : events) {
            var request = HttpRequest.newBuilder(URI.create(endpoint))
                    .timeout(Duration.ofSeconds(3))
                    .header("Authorization", "Bearer " + secret)
                    .header("Content-Type", "application/json")
                    .header("X-Event-Id", Long.toString(event.id()))
                    .POST(HttpRequest.BodyPublishers.ofString(event.payload()))
                    .build();
            try {
                if (client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode() != 204) return;
                database.update("DELETE FROM student_event_outbox WHERE event_id = ?", event.id());
            } catch (IOException exception) {
                return;
            } catch (InterruptedException exception) {
                Thread.currentThread().interrupt();
                return;
            }
        }
    }

    private record OutboxEntry(long id, String payload) {
    }
}
