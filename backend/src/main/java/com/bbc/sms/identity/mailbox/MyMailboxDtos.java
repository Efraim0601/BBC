package com.bbc.sms.identity.mailbox;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** DTOs of the self-service "Ma messagerie" endpoints. */
public final class MyMailboxDtos {

    private MyMailboxDtos() {}

    /**
     * What the signed-in employee sees about their professional mailbox.
     *
     * @param available    true when the account has a mailbox address
     * @param status       ACTIVE, DISABLED, MISSING (address set but not found on the
     *                     mail server) or UNKNOWN (mail server unreachable/not configured)
     * @param quotaBytes   null when the status is not ACTIVE/DISABLED
     * @param mustSetPassword true while the initial password has never been replaced
     */
    public record MailboxView(boolean available, String address, String status,
                              Long quotaBytes, Long usedBytes, Boolean mustSetPassword,
                              ClientSettings settings) {
        static MailboxView none() {
            return new MailboxView(false, null, null, null, null, null, null);
        }
    }

    /** Connection settings shown to configure Outlook, Thunderbird or a phone. */
    public record ClientSettings(String webmailUrl, String imapHost, int imapPort,
                                 String smtpHost, int smtpPort) {}

    public record ChangeMailboxPasswordRequest(
            @NotBlank @Size(max = 200) String currentPassword,
            @NotBlank @Size(max = 200) String newPassword,
            @NotBlank @Size(max = 200) String confirmPassword) {}
}
