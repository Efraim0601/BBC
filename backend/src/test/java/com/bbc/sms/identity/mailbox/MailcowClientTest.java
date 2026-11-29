package com.bbc.sms.identity.mailbox;

import com.bbc.sms.identity.mailbox.MailcowClient.MailboxInfo;
import com.bbc.sms.identity.mailbox.MailcowClient.MailcowException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class MailcowClientTest {

    private final ObjectMapper mapper = new ObjectMapper();
    private HttpServer server;
    private final AtomicReference<String> responseBody = new AtomicReference<>("{}");
    private final AtomicReference<String> lastApiKey = new AtomicReference<>();
    private final AtomicReference<String> lastPath = new AtomicReference<>();
    private final AtomicReference<String> lastRequestBody = new AtomicReference<>();
    private MailcowClient client;

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/v1/", exchange -> {
            lastApiKey.set(exchange.getRequestHeaders().getFirst("X-API-Key"));
            lastPath.set(exchange.getRequestURI().getRawPath());
            lastRequestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] out = responseBody.get().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, out.length);
            exchange.getResponseBody().write(out);
            exchange.close();
        });
        server.start();
        client = new MailcowClient("http://127.0.0.1:" + server.getAddress().getPort() + "/", "TEST-KEY", mapper);
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void notConfiguredWithoutUrlOrKey() {
        assertThat(new MailcowClient("", "k", mapper).configured()).isFalse();
        assertThat(new MailcowClient("http://x", " ", mapper).configured()).isFalse();
        assertThatThrownBy(() -> new MailcowClient("", "", mapper).find("a@b.c"))
                .isInstanceOf(MailcowException.class);
    }

    @Test
    void findParsesMailcowMailbox() {
        responseBody.set("""
                {"username":"abba.blama@bbcomplex.com","name":"Abba Blama","active":1,
                 "quota":1073741824,"quota_used":9089,"attributes":{"force_pw_update":"1"}}
                """);
        Optional<MailboxInfo> info = client.find("abba.blama@bbcomplex.com");
        assertThat(lastApiKey.get()).isEqualTo("TEST-KEY");
        assertThat(lastPath.get()).isEqualTo("/api/v1/get/mailbox/abba.blama%40bbcomplex.com");
        assertThat(info).contains(new MailboxInfo("abba.blama@bbcomplex.com", "Abba Blama", true,
                1_073_741_824L, 9089L, true));
    }

    @Test
    void findReturnsEmptyForUnknownMailbox() {
        responseBody.set("{}");
        assertThat(client.find("nobody@bbcomplex.com")).isEmpty();
    }

    @Test
    void setPasswordSendsEditRequestAndClearsForceFlag() throws IOException {
        responseBody.set("[{\"type\":\"success\",\"msg\":[\"mailbox_modified\",\"abba.blama@bbcomplex.com\"]}]");
        client.setPassword("abba.blama@bbcomplex.com", "Nouveau-Mail-2026");
        assertThat(lastPath.get()).isEqualTo("/api/v1/edit/mailbox");
        JsonNode sent = mapper.readTree(lastRequestBody.get());
        assertThat(sent.path("items").get(0).asText()).isEqualTo("abba.blama@bbcomplex.com");
        assertThat(sent.path("attr").path("password").asText()).isEqualTo("Nouveau-Mail-2026");
        assertThat(sent.path("attr").path("password2").asText()).isEqualTo("Nouveau-Mail-2026");
        assertThat(sent.path("attr").path("force_pw_update").asText()).isEqualTo("0");
    }

    @Test
    void setPasswordFailsWhenMailcowRefuses() {
        responseBody.set("[{\"type\":\"danger\",\"msg\":\"access_denied\"}]");
        assertThatThrownBy(() -> client.setPassword("abba.blama@bbcomplex.com", "Nouveau-Mail-2026"))
                .isInstanceOf(MailcowException.class);
    }

    @Test
    void unreachableServerIsReportedAsMailcowException() {
        MailcowClient down = new MailcowClient("http://127.0.0.1:1", "TEST-KEY", mapper);
        assertThatThrownBy(() -> down.find("abba.blama@bbcomplex.com")).isInstanceOf(MailcowException.class);
    }
}
