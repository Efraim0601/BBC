package com.bbc.sms.identity.mailbox;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Minimal client for the Mailcow REST API (https://mailcow.docs.apiary.io).
 * Only the two calls needed by "Ma messagerie" are exposed: read one mailbox,
 * and set its password. The API key is server-side only and never leaves BBC.
 *
 * <p>Disabled (all calls refused) when {@code bbc.mailbox.api-url} or
 * {@code bbc.mailbox.api-key} is empty, so environments without Mailcow keep
 * working unchanged.
 */
@Component
public class MailcowClient {

    private static final Logger log = LoggerFactory.getLogger(MailcowClient.class);

    private final String baseUrl;
    private final String apiKey;
    private final ObjectMapper mapper;
    private final HttpClient http;

    public MailcowClient(@Value("${bbc.mailbox.api-url:}") String baseUrl,
                         @Value("${bbc.mailbox.api-key:}") String apiKey,
                         ObjectMapper mapper) {
        this.baseUrl = baseUrl == null ? "" : baseUrl.trim().replaceAll("/+$", "");
        this.apiKey = apiKey == null ? "" : apiKey.trim();
        this.mapper = mapper;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    }

    public boolean configured() {
        return !baseUrl.isEmpty() && !apiKey.isEmpty();
    }

    /** Mailbox as seen by Mailcow. Sizes are in bytes. */
    public record MailboxInfo(String address, String name, boolean active,
                              long quotaBytes, long usedBytes, boolean mustChangePassword) {}

    /** Thrown when Mailcow cannot be reached or refuses a call. */
    public static class MailcowException extends RuntimeException {
        public MailcowException(String message) { super(message); }
    }

    /** Reads a mailbox; empty when it does not exist in Mailcow. */
    public Optional<MailboxInfo> find(String address) {
        requireConfigured();
        String path = "/api/v1/get/mailbox/" + URLEncoder.encode(address, StandardCharsets.UTF_8);
        JsonNode body = call(HttpRequest.newBuilder(uri(path)).GET());
        if (body == null || !body.isObject() || !body.hasNonNull("username")) return Optional.empty();
        return Optional.of(new MailboxInfo(
                body.path("username").asText(),
                body.path("name").asText(""),
                body.path("active").asInt(0) == 1,
                body.path("quota").asLong(0),
                body.path("quota_used").asLong(0),
                "1".equals(body.path("attributes").path("force_pw_update").asText("0"))));
    }

    /** Sets a new password and clears Mailcow's "change at next login" flag. */
    public void setPassword(String address, String password) {
        requireConfigured();
        Map<String, Object> payload = Map.of(
                "items", List.of(address),
                "attr", Map.of("password", password, "password2", password, "force_pw_update", "0"));
        String json;
        try {
            json = mapper.writeValueAsString(payload);
        } catch (IOException e) {
            throw new MailcowException("Requête Mailcow invalide.");
        }
        JsonNode body = call(HttpRequest.newBuilder(uri("/api/v1/edit/mailbox"))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json)));
        if (!isSuccess(body)) {
            // Mailcow answers 200 with type=danger on refusals; never log the payload.
            log.warn("Mailcow a refusé le changement de mot de passe de {} : {}", address, messageOf(body));
            throw new MailcowException("Le serveur de messagerie a refusé le nouveau mot de passe.");
        }
    }

    static boolean isSuccess(JsonNode body) {
        if (body == null || !body.isArray() || body.isEmpty()) return false;
        for (JsonNode entry : body) {
            if (!"success".equals(entry.path("type").asText())) return false;
        }
        return true;
    }

    private static String messageOf(JsonNode body) {
        if (body == null) return "réponse vide";
        if (body.isArray() && !body.isEmpty()) return body.get(0).path("msg").toString();
        return body.toString();
    }

    private void requireConfigured() {
        if (!configured()) throw new MailcowException("Messagerie non configurée.");
    }

    private URI uri(String path) {
        return URI.create(baseUrl + path);
    }

    private JsonNode call(HttpRequest.Builder builder) {
        HttpRequest request = builder
                .header("X-API-Key", apiKey)
                .header("Accept", "application/json")
                .timeout(Duration.ofSeconds(10))
                .build();
        try {
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() / 100 != 2) {
                log.warn("Mailcow a répondu HTTP {} sur {}", response.statusCode(), request.uri().getPath());
                throw new MailcowException("Serveur de messagerie indisponible.");
            }
            String text = response.body();
            return text == null || text.isBlank() ? null : mapper.readTree(text);
        } catch (IOException e) {
            log.warn("Mailcow injoignable : {}", e.getMessage());
            throw new MailcowException("Serveur de messagerie indisponible.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new MailcowException("Serveur de messagerie indisponible.");
        }
    }
}
