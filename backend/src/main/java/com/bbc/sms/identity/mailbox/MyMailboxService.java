package com.bbc.sms.identity.mailbox;

import com.bbc.sms.foundation.audit.AuditService;
import com.bbc.sms.identity.mailbox.MailcowClient.MailboxInfo;
import com.bbc.sms.identity.mailbox.MailcowClient.MailcowException;
import com.bbc.sms.identity.mailbox.MyMailboxDtos.ChangeMailboxPasswordRequest;
import com.bbc.sms.identity.mailbox.MyMailboxDtos.ClientSettings;
import com.bbc.sms.identity.mailbox.MyMailboxDtos.MailboxView;
import com.bbc.sms.platform.common.ApiException;
import com.bbc.sms.platform.security.AppUserPrincipal;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Self-service access to the employee's professional mailbox (Mailcow).
 * BBC never stores nor displays a mailbox password: the employee chooses it
 * here, after re-entering their BBC password, and BBC forwards it to Mailcow.
 */
@Service
public class MyMailboxService {

    static final int MIN_LENGTH = 10;
    static final int MAX_LENGTH = 128;

    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;
    private final MailcowClient mailcow;
    private final AuditService audit;
    private final ClientSettings settings;

    public MyMailboxService(JdbcTemplate jdbc, PasswordEncoder encoder, MailcowClient mailcow, AuditService audit,
                            @Value("${bbc.mailbox.webmail-url:}") String webmailUrl,
                            @Value("${bbc.mailbox.server-host:}") String serverHost) {
        this.jdbc = jdbc;
        this.encoder = encoder;
        this.mailcow = mailcow;
        this.audit = audit;
        this.settings = new ClientSettings(blankToNull(webmailUrl), blankToNull(serverHost), 993,
                blankToNull(serverHost), 587);
    }

    public MailboxView view(AppUserPrincipal principal) {
        Optional<String> address = addressOf(principal);
        if (address.isEmpty()) return MailboxView.none();
        String addr = address.get();
        if (!mailcow.configured()) return unknown(addr);
        try {
            return mailcow.find(addr)
                    .map(info -> fromInfo(addr, info))
                    .orElseGet(() -> new MailboxView(true, addr, "MISSING", null, null, null, settings));
        } catch (MailcowException e) {
            return unknown(addr);
        }
    }

    public void changePassword(AppUserPrincipal principal, ChangeMailboxPasswordRequest in) {
        String address = addressOf(principal)
                .orElseThrow(() -> ApiException.coded(HttpStatus.NOT_FOUND, "MAILBOX_NONE",
                        "Aucune boîte de messagerie n'est associée à votre compte."));
        if (!mailcow.configured()) {
            throw ApiException.coded(HttpStatus.SERVICE_UNAVAILABLE, "MAILBOX_UNAVAILABLE",
                    "La messagerie n'est pas encore configurée. Contactez l'administration.");
        }
        if (!currentPasswordMatches(principal, in.currentPassword())) {
            audit.record("MAILBOX_PASSWORD_CHANGE_REJECTED", "APP_USER", principal.userId().toString(),
                    null, Map.of("mailbox", address), "Mot de passe BBC incorrect");
            throw ApiException.field(HttpStatus.BAD_REQUEST, "MAILBOX_CURRENT_PASSWORD_INVALID",
                    "Votre mot de passe BBC est incorrect.", "currentPassword", "Mot de passe incorrect.");
        }
        String problem = passwordProblem(in.newPassword(), in.confirmPassword(), address);
        if (problem != null) {
            throw ApiException.field(HttpStatus.BAD_REQUEST, "MAILBOX_PASSWORD_WEAK", problem, "newPassword", problem);
        }
        try {
            mailcow.setPassword(address, in.newPassword());
        } catch (MailcowException e) {
            throw ApiException.coded(HttpStatus.BAD_GATEWAY, "MAILBOX_UNAVAILABLE", e.getMessage());
        }
        audit.record("MAILBOX_PASSWORD_CHANGED", "APP_USER", principal.userId().toString(),
                null, Map.of("mailbox", address), null);
    }

    /** Returns a French error message, or null when the new password is acceptable. */
    static String passwordProblem(String password, String confirm, String address) {
        if (password == null || password.length() < MIN_LENGTH) {
            return "Le mot de passe doit contenir au moins " + MIN_LENGTH + " caractères.";
        }
        if (password.length() > MAX_LENGTH) {
            return "Le mot de passe ne doit pas dépasser " + MAX_LENGTH + " caractères.";
        }
        if (!password.equals(confirm)) {
            return "Les deux mots de passe ne correspondent pas.";
        }
        if (password.chars().noneMatch(Character::isLetter) || password.chars().noneMatch(Character::isDigit)) {
            return "Le mot de passe doit contenir au moins une lettre et un chiffre.";
        }
        if (password.chars().anyMatch(Character::isWhitespace)) {
            return "Le mot de passe ne doit pas contenir d'espace.";
        }
        String local = address == null ? "" : address.split("@", 2)[0].toLowerCase(Locale.ROOT);
        if (!local.isEmpty() && password.toLowerCase(Locale.ROOT).contains(local)) {
            return "Le mot de passe ne doit pas contenir votre adresse.";
        }
        return null;
    }

    private Optional<String> addressOf(AppUserPrincipal principal) {
        if (principal == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Session expirée ou authentification requise.");
        }
        // The employee record wins; accounts without one (administrators…) may
        // carry their own address on app_user.
        List<String> rows = jdbc.queryForList("""
                SELECT COALESCE(e.mailbox_address, u.mailbox_address) AS mailbox_address
                  FROM app_user u
                  LEFT JOIN employee e ON e.id = u.employee_id AND e.school_id = u.school_id AND e.active
                 WHERE u.id = ? AND u.school_id = ? AND u.active
                   AND COALESCE(e.mailbox_address, u.mailbox_address) IS NOT NULL
                """, String.class, principal.userId(), principal.schoolId());
        return rows.stream().filter(a -> a != null && !a.isBlank()).findFirst().map(String::trim);
    }

    private boolean currentPasswordMatches(AppUserPrincipal principal, String raw) {
        List<String> hashes = jdbc.queryForList(
                "SELECT password_hash FROM app_user WHERE id = ? AND school_id = ? AND active",
                String.class, principal.userId(), principal.schoolId());
        return !hashes.isEmpty() && raw != null && encoder.matches(raw, hashes.get(0));
    }

    private MailboxView fromInfo(String address, MailboxInfo info) {
        return new MailboxView(true, address, info.active() ? "ACTIVE" : "DISABLED",
                info.quotaBytes(), info.usedBytes(), info.mustChangePassword(), settings);
    }

    private MailboxView unknown(String address) {
        return new MailboxView(true, address, "UNKNOWN", null, null, null, settings);
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }
}
