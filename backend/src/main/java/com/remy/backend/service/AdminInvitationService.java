package com.remy.backend.service;

import com.remy.backend.model.*;
import com.remy.backend.repository.*;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.security.*;
import java.nio.charset.StandardCharsets;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

@Service
public class AdminInvitationService {
    private final AdminInvitationRepository invitations;
    private final UserRepository users;
    public AdminInvitationService(AdminInvitationRepository invitations, UserRepository users) {
        this.invitations = invitations;
        this.users = users;
    }
    public record CreatedInvitation(String code, String email, Instant expiresAt) {}
    public static String normalizeEmail(String email) { return email.trim().toLowerCase(Locale.ROOT); }
    private String hash(String code) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(code.getBytes(StandardCharsets.UTF_8))); }
        catch (NoSuchAlgorithmException ex) { throw new IllegalStateException(ex); }
    }
    @Transactional
    public CreatedInvitation create(Long adminId, String email) {
        var admin = users.findById(adminId).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        if (admin.getRole() != Role.ADMIN) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        if (email == null || !email.trim().matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid invitation email.");
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        String code = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        var invite = new AdminInvitation();
        invite.tokenHash = hash(code);
        invite.email = normalizeEmail(email);
        invite.invitedBy = adminId;
        invite.expiresAt = Instant.now().plus(7, ChronoUnit.DAYS);
        invitations.save(invite);
        return new CreatedInvitation(code, invite.email, invite.expiresAt);
    }
    // Caller transaction includes account creation, so failed signup does not consume an invite.
    @Transactional
    public void redeem(String code, String email) {
        var invite = invitations.findForRedemption(hash(code.trim()))
                .orElseThrow(this::invalid);
        if (invite.usedAt != null || !invite.expiresAt.isAfter(Instant.now())
                || !invite.email.equals(normalizeEmail(email))
                || users.findById(invite.invitedBy).filter(u -> u.getRole() == Role.ADMIN).isEmpty()) throw invalid();
        invite.usedAt = Instant.now();
        invitations.save(invite);
    }
    private ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.FORBIDDEN, "Invitation is invalid, expired, already used, or for a different email.");
    }
}
