package ru.itmo.students.dto;

/** External page numbers start at 1; conversion to Spring's zero-based pages belongs to the service. */
@com.fasterxml.jackson.databind.annotation.JsonDeserialize(using = ru.itmo.students.validation.StudentQueryDeserializer.class)
public record StudentQueryRequest(
        Integer page, Integer limit, String search, String group,
        Integer dorm, Integer room, Boolean isForeigner, String sort,
        Integer isu, String fio, java.time.LocalDate date, String notes) {
    public StudentQueryRequest(Integer page, Integer limit, String search, String group,
                               Integer dorm, Integer room, Boolean isForeigner, String sort) {
        this(page, limit, search, group, dorm, room, isForeigner, sort, null, null, null, null);
    }
}
