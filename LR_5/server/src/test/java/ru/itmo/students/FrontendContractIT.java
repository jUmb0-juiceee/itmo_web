package ru.itmo.students;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest @AutoConfigureMockMvc @ActiveProfiles("integration-test") @Transactional
@WithMockUser(roles = "ADMIN")
class FrontendContractIT {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;

    @Test void getAndQueryPaginationFallbacksAreIdentical() throws Exception {
        var get = mvc.perform(get("/api/students").param("page", "oops").param("limit", "7"))
                .andExpect(status().isOk()).andReturn().getResponse();
        var query = mvc.perform(request(HttpMethod.valueOf("QUERY"), "/api/students")
                .contentType(MediaType.APPLICATION_JSON).content("{\"page\":\"oops\",\"limit\":7}"))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertThat(json.readTree(query.getContentAsString())).isEqualTo(json.readTree(get.getContentAsString()));
    }
    @ParameterizedTest @ValueSource(strings = {"oops", "1", ""})
    void invalidBooleanIsNeverCoercedToFalse(String value) throws Exception {
        String body = json.writeValueAsString(java.util.Map.of("isForeigner", value));
        mvc.perform(get("/api/students").param("isForeigner", value)).andExpect(status().isBadRequest());
        mvc.perform(request(HttpMethod.valueOf("QUERY"), "/api/students").contentType(MediaType.APPLICATION_JSON)
                .content(body)).andExpect(status().isBadRequest());
    }
    @Test void directCrudChangesListAndDossierEtags() throws Exception {
        String body = "{\"isu\":884321,\"fio\":\"Иванов Иван Иванович\",\"group\":\"M3301\"}";
        String before = mvc.perform(get("/api/students")).andReturn().getResponse().getHeader("ETag");
        mvc.perform(post("/api/students").contentType(MediaType.APPLICATION_JSON).content(body)).andExpect(status().isCreated());
        var list = mvc.perform(get("/api/students").header("If-None-Match", before)).andExpect(status().isOk()).andReturn().getResponse();
        assertThat(list.getHeader("ETag")).isNotEqualTo(before);
        mvc.perform(request(HttpMethod.valueOf("QUERY"), "/api/students").contentType(MediaType.APPLICATION_JSON)
                .content("{}").header("If-None-Match", list.getHeader("ETag"))).andExpect(status().isNotModified());
        String detail = mvc.perform(get("/api/students/884321")).andReturn().getResponse().getHeader("ETag");
        mvc.perform(patch("/api/students/884321").contentType(MediaType.APPLICATION_JSON).content("{\"notes\":\"changed\"}"))
                .andExpect(status().isOk());
        mvc.perform(get("/api/students/884321").header("If-None-Match", detail)).andExpect(status().isOk());
        mvc.perform(delete("/api/students/884321")).andExpect(status().isNoContent());
        mvc.perform(get("/api/students/884321").header("If-None-Match", detail)).andExpect(status().isNotFound());
    }
    @Test void conditionalQuerySupportsWeakTagsListsAndWildcardButDifferentBodiesHaveDifferentRepresentations() throws Exception {
        var response=mvc.perform(request(HttpMethod.valueOf("QUERY"),"/api/students").contentType(MediaType.APPLICATION_JSON)
                .content("{}")).andExpect(status().isOk()).andReturn().getResponse();
        String tag=response.getHeader("ETag");
        for(String condition:new String[]{"W/"+tag,"\"other\", W/"+tag,"*"})
            mvc.perform(request(HttpMethod.valueOf("QUERY"),"/api/students").contentType(MediaType.APPLICATION_JSON)
                    .content("{}").header("If-None-Match",condition)).andExpect(status().isNotModified())
                    .andExpect(header().string("ETag",tag)).andExpect(content().string(""));
        mvc.perform(request(HttpMethod.valueOf("QUERY"),"/api/students").contentType(MediaType.APPLICATION_JSON)
                .content("{\"limit\":7}").header("If-None-Match",tag)).andExpect(status().isOk());
    }
}
