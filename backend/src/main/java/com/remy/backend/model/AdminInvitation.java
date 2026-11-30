package com.remy.backend.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "admin_invitations")
public class AdminInvitation {
    @Id @Column(length = 64) public String tokenHash;
    @Column(nullable = false) public String email;
    @Column(nullable = false) public Long invitedBy;
    @Column(nullable = false) public Instant expiresAt;
    public Instant usedAt;
}
