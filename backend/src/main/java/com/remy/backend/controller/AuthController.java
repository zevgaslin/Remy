package com.remy.backend.controller;

import com.remy.backend.dto.AuthResponse;
import com.remy.backend.dto.LoginRequest;
import com.remy.backend.dto.RegisterRequest;
import com.remy.backend.model.User;
import com.remy.backend.repository.UserRepository;
import com.remy.backend.service.SessionTokenService;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final com.remy.backend.service.AdminInvitationService invitations;
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final SessionTokenService tokenService;

    public AuthController(UserRepository userRepository, PasswordEncoder passwordEncoder, SessionTokenService tokenService, com.remy.backend.service.AdminInvitationService invitations) {
        this.invitations = invitations;
        this.userRepository = userRepository;
        this.passwordEncoder = passwordEncoder;
        this.tokenService = tokenService;
    }

    @org.springframework.transaction.annotation.Transactional
    @PostMapping("/register")
    public ResponseEntity<?> register(@RequestBody RegisterRequest request) {
        if (isBlank(request.getUsername()) || isBlank(request.getEmail()) || isBlank(request.getPassword())) {
            return ResponseEntity.badRequest().body(Map.of("error", "Username, email, and password are required."));
        }
        request.setEmail(com.remy.backend.service.AdminInvitationService.normalizeEmail(request.getEmail()));
        com.remy.backend.model.Role role;
        try {
            role = request.getRole() == null ? com.remy.backend.model.Role.USER
                    : com.remy.backend.model.Role.valueOf(request.getRole());
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("error", "Choose USER or ADMIN as the account type."));
        }
        if (userRepository.existsByUsername(request.getUsername())) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "Username is already taken."));
        }
        if (userRepository.existsByEmail(request.getEmail())) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Map.of("error", "Email is already registered."));
        }

        boolean invited = !isBlank(request.getInvitationCode());
        if (role == com.remy.backend.model.Role.ADMIN && !invited) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("error", "An invitation from a current admin is required."));
        }
        if (invited) {
            invitations.redeem(request.getInvitationCode(), request.getEmail());
            role = com.remy.backend.model.Role.ADMIN;
        }
        User user = new User();
        user.setRole(role);
        user.setUsername(request.getUsername());
        user.setEmail(request.getEmail());
        user.setPasswordHash(passwordEncoder.encode(request.getPassword()));
        User saved = userRepository.save(user);

        return ResponseEntity.status(HttpStatus.CREATED).body(toResponse(saved));
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(@RequestBody LoginRequest request) {
        Optional<User> match = userRepository.findByUsername(request.getUsername());
        if (match.isEmpty() || !passwordEncoder.matches(request.getPassword(), match.get().getPasswordHash())) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(Map.of("error", "Invalid username or password."));
        }
        return ResponseEntity.ok(toResponse(match.get()));
    }

    /** Lets the frontend check, after a page refresh, that a saved token still belongs to a live session. */
    @GetMapping("/me")
    public ResponseEntity<?> currentUser(
            @RequestHeader(value = "Authorization", required = false) String authHeader) {
        Optional<User> user = tokenService.resolveUserId(authHeader).flatMap(userRepository::findById);
        if (user.isEmpty()) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("error", "Your session has ended. Please log in again."));
        }
        return ResponseEntity.ok(Map.of(
                "id", user.get().getId(),
                "username", user.get().getUsername(),
                "email", user.get().getEmail(),
                "role", user.get().getRole().name()));
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(
            @RequestHeader(value = "Authorization", required = false) String authHeader) {
        tokenService.revoke(authHeader);
        return ResponseEntity.ok(Map.of("loggedOut", true));
    }

    private AuthResponse toResponse(User user) {
        String token = tokenService.issueToken(user.getId());
        return new AuthResponse(user.getId(), user.getUsername(), user.getEmail(), token, user.getRole().name());
    }

    private boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
