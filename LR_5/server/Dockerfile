# syntax=docker/dockerfile:1
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /build
COPY pom.xml ./
COPY src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -B -U -DskipTests package

FROM eclipse-temurin:17-jre-jammy AS runtime
RUN useradd --uid 10001 --create-home app
WORKDIR /app
COPY --from=build /build/target/students-server-0.1.0-SNAPSHOT.jar app.jar
USER app
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
