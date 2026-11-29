package com.bbc.sms.identity.mailbox;

import com.bbc.sms.identity.mailbox.MyMailboxDtos.ChangeMailboxPasswordRequest;
import com.bbc.sms.identity.mailbox.MyMailboxDtos.MailboxView;
import com.bbc.sms.platform.security.AppUserPrincipal;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * "Ma messagerie" — every signed-in user can read and manage their OWN mailbox.
 * Lives under /api/access/me/ so it is exempt from the parcours scope filter:
 * the mailbox is personal, not tied to a level of the school.
 */
@RestController
@RequestMapping("/api/access/me/mailbox")
public class MyMailboxController {

    private final MyMailboxService service;

    public MyMailboxController(MyMailboxService service) {
        this.service = service;
    }

    @GetMapping
    public MailboxView mine(@AuthenticationPrincipal AppUserPrincipal principal) {
        return service.view(principal);
    }

    @PostMapping("/password")
    public ResponseEntity<Void> changePassword(@AuthenticationPrincipal AppUserPrincipal principal,
                                               @Valid @RequestBody ChangeMailboxPasswordRequest in) {
        service.changePassword(principal, in);
        return ResponseEntity.noContent().build();
    }
}
