package ru.itmo.students.service;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.persistence.EntityManager;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.itmo.students.dto.StudentWriteRequest;
import ru.itmo.students.entity.StudentEntity;
import ru.itmo.students.exception.ApiException;
import ru.itmo.students.repository.StudentRepository;
import ru.itmo.students.validation.StudentInputParser;
import ru.itmo.students.validation.StudentValidator;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@PreAuthorize("hasRole('ADMIN')")
public class StudentCsvImport {
    private final StudentRepository students;
    private final StudentService service;
    private final StudentInputParser parser;
    private final StudentValidator validator;
    private final EntityManager entityManager;

    public StudentCsvImport(StudentRepository students, StudentService service, StudentInputParser parser,
                            StudentValidator validator, EntityManager entityManager) {
        this.students = students;
        this.service = service;
        this.parser = parser;
        this.validator = validator;
        this.entityManager = entityManager;
    }

    @Transactional(readOnly = true)
    public List<PreviewRow> preview(List<JsonNode> rows) {
        var parsed = new LinkedHashMap<Integer, StudentWriteRequest>();
        var result = new ArrayList<PreviewRow>();
        for (int index = 0; index < rows.size(); index++) {
            try {
                var student = validator.normalize(parser.write(rows.get(index), false), false);
                parsed.put(index, student);
                result.add(null);
            } catch (ApiException exception) {
                result.add(new PreviewRow(null, null, errorText(exception)));
            }
        }
        if (parsed.isEmpty()) return result;
        var isus = parsed.values().stream().map(StudentWriteRequest::isu).distinct().toList();
        var existing = students.findByIsuIn(isus).stream()
                .collect(Collectors.toMap(StudentEntity::getIsu, Function.identity()));
        parsed.forEach((index, student) -> {
            var current = existing.get(student.isu());
            result.set(index, new PreviewRow(student, current == null ? null : revisionOf(current), null));
        });
        return result;
    }

    @Transactional
    public String apply(ImportRow row) {
        String actor = SecurityContextHolder.getContext().getAuthentication().getName();
        String action = row.expectedRevision() == null ? "created" : "updated";
        int inserted = entityManager.createNativeQuery("""
                INSERT INTO student_import_receipts(operation_id, actor, action)
                VALUES (CAST(? AS uuid), ?, ?) ON CONFLICT DO NOTHING
                """)
                .setParameter(1, row.operationId().toString()).setParameter(2, actor).setParameter(3, action)
                .executeUpdate();
        if (inserted == 0) {
            List<?> receipts = entityManager.createNativeQuery("""
                    SELECT action FROM student_import_receipts
                    WHERE operation_id = CAST(? AS uuid) AND actor = ?
                    """).setParameter(1, row.operationId().toString()).setParameter(2, actor)
                    .getResultList();
            if (receipts.isEmpty()) throw conflict();
            return receipts.get(0).toString();
        }
        var student = validator.normalize(parser.write(row.student(), false), false);
        if (row.expectedRevision() == null) {
            service.create(student);
        } else {
            var current = students.findByIsuForUpdate(student.isu()).orElseThrow(StudentCsvImport::conflict);
            if (!revisionOf(current).equals(row.expectedRevision())) throw conflict();
            service.replace(student.isu(), student);
        }
        return action;
    }

    public static String errorText(ApiException exception) {
        return exception.error().details().entrySet().stream()
                .map(entry -> entry.getKey() + ": " + entry.getValue())
                .collect(Collectors.collectingAndThen(Collectors.joining("; "),
                        details -> details.isEmpty() ? exception.getMessage() : details));
    }

    private static String revisionOf(StudentEntity student) {
        return student.getId() + ":" + student.getVersion();
    }

    private static ApiException conflict() {
        return new ApiException(HttpStatus.CONFLICT, "Запись изменилась после предпросмотра");
    }

    public record PreviewRow(StudentWriteRequest student, String revision, String error) {
    }

    public record ImportRow(UUID operationId, JsonNode student, String expectedRevision) {
    }
}
