package com.remy.backend.controller;

import com.remy.backend.security.AdminOnly;
import com.remy.backend.service.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/admin/invitations")
@AdminOnly
public class AdminInvitationController {
    private final AdminInvitationService invitations;
    private final SessionTokenService sessions;
    public AdminInvitationController(AdminInvitationService invitations, SessionTokenService sessions) {
        this.invitations = invitations; this.sessions = sessions;
    }
    public record InviteRequest(String email) {}
    @PostMapping
    @ResponseStatus(org.springframework.http.HttpStatus.CREATED)
    public AdminInvitationService.CreatedInvitation create(@RequestHeader("Authorization") String authorization,
            @RequestBody InviteRequest request) {
        return invitations.create(sessions.resolveUserId(authorization).orElseThrow(), request.email());
    }
}
