package com.bbc.sms.identity.mailbox;

import com.bbc.sms.foundation.audit.AuditService;
import com.bbc.sms.identity.mailbox.MailcowClient.MailboxInfo;
import com.bbc.sms.identity.mailbox.MailcowClient.MailcowException;
import com.bbc.sms.identity.mailbox.MyMailboxDtos.ChangeMailboxPasswordRequest;
import com.bbc.sms.identity.mailbox.MyMailboxDtos.MailboxView;
import com.bbc.sms.platform.common.ApiException;
import com.bbc.sms.platform.security.AppUserPrincipal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class MyMailboxServiceTest {

    private static final String ADDRESS = "abba.blama@bbcomplex.com";
    private static final String BBC_PASSWORD = "MotDePasseBBC-2026";

    private final PasswordEncoder encoder = new BCryptPasswordEncoder(4);
    private JdbcTemplate jdbc;
    private MailcowClient mailcow;
    private AuditService audit;
    private MyMailboxService service;
    private AppUserPrincipal principal;

    @BeforeEach
    void setUp() {
        jdbc = mock(JdbcTemplate.class);
        mailcow = mock(MailcowClient.class);
        audit = mock(AuditService.class);
        service = new MyMailboxService(jdbc, encoder, mailcow, audit,
                "https://mail.bbcomplex.com/SOGo/", "mail.bbcomplex.com");
        principal = new AppUserPrincipal(UUID.randomUUID(), UUID.randomUUID(), "ablama", "TEACHER", "Abba Blama", "AB");
        when(mailcow.configured()).thenReturn(true);
    }

    private void mailboxAddress(String address) {
        when(jdbc.queryForList(contains("mailbox_address"), eq(String.class), any(), any()))
                .thenReturn(address == null ? List.of() : List.of(address));
    }

    private void bbcPassword(String raw) {
        when(jdbc.queryForList(contains("password_hash"), eq(String.class), any(), any()))
                .thenReturn(List.of(encoder.encode(raw)));
    }

    private static ChangeMailboxPasswordRequest request(String current, String password) {
        return new ChangeMailboxPasswordRequest(current, password, password);
    }

    @Test
    void viewWithoutMailboxIsNotAvailable() {
        mailboxAddress(null);
        MailboxView view = service.view(principal);
        assertThat(view.available()).isFalse();
        assertThat(view.address()).isNull();
    }

    @Test
    void viewShowsActiveMailboxWithUsageAndSettings() {
        mailboxAddress(ADDRESS);
        when(mailcow.find(ADDRESS)).thenReturn(Optional.of(
                new MailboxInfo(ADDRESS, "Abba Blama", true, 1_073_741_824L, 2048L, true)));
        MailboxView view = service.view(principal);
        assertThat(view.available()).isTrue();
        assertThat(view.status()).isEqualTo("ACTIVE");
        assertThat(view.usedBytes()).isEqualTo(2048L);
        assertThat(view.mustSetPassword()).isTrue();
        assertThat(view.settings().imapHost()).isEqualTo("mail.bbcomplex.com");
        assertThat(view.settings().webmailUrl()).isEqualTo("https://mail.bbcomplex.com/SOGo/");
    }

    @Test
    void viewStillShowsAddressWhenMailServerIsDown() {
        mailboxAddress(ADDRESS);
        when(mailcow.find(ADDRESS)).thenThrow(new MailcowException("down"));
        MailboxView view = service.view(principal);
        assertThat(view.address()).isEqualTo(ADDRESS);
        assertThat(view.status()).isEqualTo("UNKNOWN");
    }

    @Test
    void viewReportsMissingMailbox() {
        mailboxAddress(ADDRESS);
        when(mailcow.find(ADDRESS)).thenReturn(Optional.empty());
        assertThat(service.view(principal).status()).isEqualTo("MISSING");
    }

    @Test
    void changePasswordForwardsToMailcowAndAudits() {
        mailboxAddress(ADDRESS);
        bbcPassword(BBC_PASSWORD);
        service.changePassword(principal, request(BBC_PASSWORD, "Nouveau-Mail-2026"));
        verify(mailcow).setPassword(ADDRESS, "Nouveau-Mail-2026");
        verify(audit).record(eq("MAILBOX_PASSWORD_CHANGED"), eq("APP_USER"), eq(principal.userId().toString()),
                any(), any(), any());
    }

    @Test
    void changePasswordRequiresTheCurrentBbcPassword() {
        mailboxAddress(ADDRESS);
        bbcPassword(BBC_PASSWORD);
        assertThatThrownBy(() -> service.changePassword(principal, request("mauvais", "Nouveau-Mail-2026")))
                .isInstanceOf(ApiException.class)
                .extracting(e -> ((ApiException) e).getStatus())
                .isEqualTo(HttpStatus.BAD_REQUEST);
        verify(mailcow, never()).setPassword(anyString(), anyString());
    }

    @Test
    void changePasswordWithoutMailboxIsNotFound() {
        mailboxAddress(null);
        assertThatThrownBy(() -> service.changePassword(principal, request(BBC_PASSWORD, "Nouveau-Mail-2026")))
                .isInstanceOf(ApiException.class)
                .extracting(e -> ((ApiException) e).getStatus())
                .isEqualTo(HttpStatus.NOT_FOUND);
    }

    @Test
    void changePasswordSurfacesMailServerFailureAsBadGateway() {
        mailboxAddress(ADDRESS);
        bbcPassword(BBC_PASSWORD);
        org.mockito.Mockito.doThrow(new MailcowException("refusé"))
                .when(mailcow).setPassword(anyString(), anyString());
        assertThatThrownBy(() -> service.changePassword(principal, request(BBC_PASSWORD, "Nouveau-Mail-2026")))
                .isInstanceOf(ApiException.class)
                .extracting(e -> ((ApiException) e).getStatus())
                .isEqualTo(HttpStatus.BAD_GATEWAY);
    }

    @Test
    void passwordRules() {
        assertThat(MyMailboxService.passwordProblem("Court1", "Court1", ADDRESS)).contains("10 caractères");
        assertThat(MyMailboxService.passwordProblem("SansChiffreDuTout", "SansChiffreDuTout", ADDRESS)).contains("chiffre");
        assertThat(MyMailboxService.passwordProblem("Valide-2026x", "Autre-2026xx", ADDRESS)).contains("correspondent");
        assertThat(MyMailboxService.passwordProblem("avec espace 2026", "avec espace 2026", ADDRESS)).contains("espace");
        assertThat(MyMailboxService.passwordProblem("abba.blama2026", "abba.blama2026", ADDRESS)).contains("adresse");
        assertThat(MyMailboxService.passwordProblem("Nouveau-Mail-2026", "Nouveau-Mail-2026", ADDRESS)).isNull();
    }
}
