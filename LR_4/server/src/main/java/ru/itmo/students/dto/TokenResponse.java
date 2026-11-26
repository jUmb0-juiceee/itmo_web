package ru.itmo.students.dto;

public record TokenResponse(String accessToken, @com.fasterxml.jackson.annotation.JsonIgnore String refreshToken, String tokenType,
                            long expiresIn, long refreshExpiresIn, UserResponse user) {
    @Override public String toString() { return "TokenResponse[tokens=<redacted>]"; }
}
