package ru.itmo.students.controller;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import ru.itmo.students.exception.ApiException;
import ru.itmo.students.service.StudentCsvImport;

import java.util.ArrayList;
import java.util.List;

@RestController
@RequestMapping("/api/students")
@PreAuthorize("hasRole('ADMIN')")
public class StudentCsvImportController {
    private final StudentCsvImport importer;

    public StudentCsvImportController(StudentCsvImport importer) {
        this.importer = importer;
    }

    @PostMapping("/import-preview")
    public List<StudentCsvImport.PreviewRow> preview(@RequestBody List<JsonNode> rows) {
        checkSize(rows);
        return importer.preview(rows);
    }

    @PostMapping("/import-apply")
    public List<ImportResult> apply(@RequestBody List<StudentCsvImport.ImportRow> rows) {
        checkSize(rows);
        var results = new ArrayList<ImportResult>();
        for (var row : rows) {
            if (row == null || row.operationId() == null) {
                results.add(new ImportResult("invalid", "Некорректный идентификатор операции"));
                continue;
            }
            try {
                results.add(new ImportResult(importer.apply(row), null));
            } catch (ApiException exception) {
                String status = exception.status() == HttpStatus.CONFLICT ? "conflict" : "invalid";
                results.add(new ImportResult(status, StudentCsvImport.errorText(exception)));
            } catch (DataIntegrityViolationException exception) {
                results.add(new ImportResult("conflict", "Запись конфликтует с текущими данными"));
            }
        }
        return results;
    }

    private static void checkSize(List<?> rows) {
        if (rows.isEmpty() || rows.size() > 25) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "В пакете должно быть от 1 до 25 строк");
        }
    }

    public record ImportResult(String status, String error) {
    }
}
