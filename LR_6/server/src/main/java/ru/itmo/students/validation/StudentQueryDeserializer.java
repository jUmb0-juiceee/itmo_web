package ru.itmo.students.validation;

import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.databind.DeserializationContext;
import com.fasterxml.jackson.databind.deser.std.StdDeserializer;
import ru.itmo.students.dto.StudentQueryRequest;
import java.io.IOException;

/** GET scalars and QUERY JSON use exactly the same coercion and pagination rules. */
public class StudentQueryDeserializer extends StdDeserializer<StudentQueryRequest> {
    public StudentQueryDeserializer() { super(StudentQueryRequest.class); }
    @Override public StudentQueryRequest deserialize(JsonParser parser, DeserializationContext context) throws IOException {
        return StudentInputParser.parseQuery(parser.readValueAsTree());
    }
}
