package com.remy.backend.controller;

import static org.assertj.core.api.Assertions.assertThat;

import com.remy.backend.dto.LoginRequest;
import com.remy.backend.dto.RegisterRequest;
import com.remy.backend.model.UserSession;
import com.remy.backend.repository.UserRepository;
import com.remy.backend.repository.UserSessionRepository;
import com.remy.backend.service.DatabaseTokenService;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.TestPropertySource;

/**
 * Verifies register/login actually work end to end against a real (isolated,
 * in-memory) database - not just that the endpoints exist.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)

class AuthControllerTest {
    @org.springframework.test.context.DynamicPropertySource
    static void database(org.springframework.test.context.DynamicPropertyRegistry registry) {
        com.remy.backend.support.PostgresTestDatabase.configure(registry, "auth_test");
    }


    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private UserSessionRepository sessionRepository;

    @Autowired
    private UserRepository userRepository;

    private ResponseEntity<Map> me(String token) {
        HttpHeaders headers = new HttpHeaders();
        if (token != null) {
            headers.set("Authorization", "Bearer " + token);
        }
        return restTemplate.exchange("/api/auth/me", HttpMethod.GET, new HttpEntity<>(headers), Map.class);
    }

    private RegisterRequest registerRequest(String username, String email, String password) {
        RegisterRequest request = new RegisterRequest();
        request.setUsername(username);
        request.setEmail(email);
        request.setPassword(password);
        return request;
    }

    @Test
    void registerCreatesAccountAndNeverReturnsPasswordHash() {
        ResponseEntity<Map> response = restTemplate.postForEntity(
                "/api/auth/register",
                registerRequest("viability_user", "viability@example.com", "correctHorseBattery"),
                Map.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(response.getBody()).containsKeys("id", "username", "email", "token");
        assertThat(response.getBody()).doesNotContainKey("passwordHash");
        assertThat(response.getBody()).doesNotContainKey("password");
    }

    @Test
    void adminSignupAndOverviewAreRestrictedByStoredRole() {
        var request = registerRequest("overview_admin", "overview_admin@example.com", "password123");
        var seed = new com.remy.backend.model.User();
        seed.setUsername("inviter"); seed.setEmail("inviter@example.com"); seed.setPasswordHash("unused");
        seed.setRole(com.remy.backend.model.Role.ADMIN);
        seed = userRepository.save(seed);
        var inviterHeaders = new HttpHeaders();
        inviterHeaders.setBearerAuth(tokenService.issueToken(seed.getId()));
        var invite = restTemplate.exchange("/api/admin/invitations", HttpMethod.POST,
                new HttpEntity<>(Map.of("email", request.getEmail()), inviterHeaders), Map.class);
        assertThat(invite.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        request.setInvitationCode((String) invite.getBody().get("code"));
        var admin = restTemplate.postForEntity("/api/auth/register", request, Map.class);
        assertThat(admin.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(admin.getBody()).containsEntry("role", "ADMIN");
        var normal = restTemplate.postForEntity("/api/auth/register",
                registerRequest("overview_user", "overview_user@example.com", "password123"), Map.class);
        assertThat(normal.getBody()).containsEntry("role", "USER");
        var headers = new HttpHeaders();
        headers.setBearerAuth((String) admin.getBody().get("token"));
        var overview = restTemplate.exchange("/api/admin/overview", HttpMethod.GET, new HttpEntity<>(headers), Map.class);
        assertThat(overview.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(overview.getBody()).containsKeys("users", "meals");
        assertThat(overview.getBody().toString()).contains("overview_user").doesNotContain("passwordHash");
        headers.setBearerAuth((String) normal.getBody().get("token"));
        assertThat(restTemplate.exchange("/api/admin/overview", HttpMethod.GET,
                new HttpEntity<>(headers), Map.class).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(restTemplate.getForEntity("/api/admin/overview", Map.class).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Autowired private com.remy.backend.service.SessionTokenService tokenService;
    @Autowired private com.remy.backend.service.AdminInvitationService invitations;
    @Autowired private com.remy.backend.repository.AdminInvitationRepository invitationRepository;

    @Test
    void invitationsRequireAdminAndCannotBeForgedReusedOrUsedForAnotherEmail() {
        var seed = new com.remy.backend.model.User();
        seed.setUsername("secure_inviter"); seed.setEmail("secure_inviter@example.com"); seed.setPasswordHash("unused");
        seed.setRole(com.remy.backend.model.Role.ADMIN);
        seed = userRepository.save(seed);
        var request = registerRequest("invited_secure", "invited_secure@example.com", "password123");
        request.setRole("ADMIN");
        assertThat(restTemplate.postForEntity("/api/auth/register", request, Map.class).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        request.setInvitationCode("made-up");
        assertThat(restTemplate.postForEntity("/api/auth/register", request, Map.class).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        var invite = invitations.create(seed.getId(), request.getEmail());
        request.setInvitationCode(invite.code());
        request.setEmail("wrong@example.com");
        assertThat(restTemplate.postForEntity("/api/auth/register", request, Map.class).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        request.setEmail(invite.email());
        var accepted = restTemplate.postForEntity("/api/auth/register", request, Map.class);
        assertThat(accepted.getStatusCode()).isEqualTo(HttpStatus.CREATED);
        assertThat(accepted.getBody()).containsEntry("role", "ADMIN");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> invitations.redeem(invite.code(), invite.email()))
                .isInstanceOf(org.springframework.web.server.ResponseStatusException.class);
        request.setUsername("expired_user");
        var expired = invitations.create(seed.getId(), "expired@example.com");
        var row = invitationRepository.findAll().stream().filter(v -> v.email.equals(expired.email())).findFirst().orElseThrow();
        row.expiresAt = Instant.now().minusSeconds(1); invitationRepository.save(row);
        request.setInvitationCode(expired.code()); request.setEmail(expired.email());
        assertThat(restTemplate.postForEntity("/api/auth/register", request, Map.class).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(restTemplate.postForEntity("/api/admin/invitations", Map.of("email", "someone@example.com"), Map.class).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        var normal = restTemplate.postForEntity("/api/auth/register", registerRequest("no_invite_right", "no_invite@example.com", "password123"), Map.class);
        var headers = new HttpHeaders(); headers.setBearerAuth((String) normal.getBody().get("token"));
        assertThat(restTemplate.exchange("/api/admin/invitations", HttpMethod.POST,
                new HttpEntity<>(Map.of("email", "someone@example.com"), headers), Map.class).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void invalidRoleIsRejected() {
        var request = registerRequest("invalid_role", "invalid_role@example.com", "password123");
        request.setRole("OWNER");
        assertThat(restTemplate.postForEntity("/api/auth/register", request, Map.class).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    void registerRejectsDuplicateUsername() {
        restTemplate.postForEntity(
                "/api/auth/register", registerRequest("dupe_user", "one@example.com", "password123"), Map.class);

        ResponseEntity<Map> response = restTemplate.postForEntity(
                "/api/auth/register", registerRequest("dupe_user", "two@example.com", "password123"), Map.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    }

    @Test
    void loginSucceedsWithCorrectCredentials() {
        restTemplate.postForEntity(
                "/api/auth/register",
                registerRequest("login_ok_user", "loginok@example.com", "mypassword123"),
                Map.class);

        LoginRequest login = new LoginRequest();
        login.setUsername("login_ok_user");
        login.setPassword("mypassword123");

        ResponseEntity<Map> response = restTemplate.postForEntity("/api/auth/login", login, Map.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).containsKey("token");
    }

    @Test
    void loginRejectsWrongPasswordAndUnknownUserWithTheSameMessage() {
        restTemplate.postForEntity(
                "/api/auth/register",
                registerRequest("login_fail_user", "loginfail@example.com", "therealpassword"),
                Map.class);

        LoginRequest wrongPassword = new LoginRequest();
        wrongPassword.setUsername("login_fail_user");
        wrongPassword.setPassword("notTheRealPassword");
        ResponseEntity<Map> wrongPasswordResponse =
                restTemplate.postForEntity("/api/auth/login", wrongPassword, Map.class);

        LoginRequest unknownUser = new LoginRequest();
        unknownUser.setUsername("someone_who_does_not_exist");
        unknownUser.setPassword("whatever");
        ResponseEntity<Map> unknownUserResponse =
                restTemplate.postForEntity("/api/auth/login", unknownUser, Map.class);

        assertThat(wrongPasswordResponse.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(unknownUserResponse.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(wrongPasswordResponse.getBody().get("error"))
                .isEqualTo(unknownUserResponse.getBody().get("error"));
    }

    @Test
    void savedTokenStaysValidUntilLogout() {
        String token = (String) restTemplate.postForEntity("/api/auth/register",
                registerRequest("session_user", "session@example.com", "password123"), Map.class)
                .getBody().get("token");

        ResponseEntity<Map> current = me(token);
        assertThat(current.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(current.getBody()).containsEntry("username", "session_user").doesNotContainKey("token");

        HttpHeaders headers = new HttpHeaders();
        headers.set("Authorization", "Bearer " + token);
        ResponseEntity<Map> logout = restTemplate.exchange(
                "/api/auth/logout", HttpMethod.POST, new HttpEntity<>(headers), Map.class);
        assertThat(logout.getStatusCode()).isEqualTo(HttpStatus.OK);

        assertThat(me(token).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(me(null).getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(me("made-up-token").getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void sessionsSurviveABackendRestartButNotExpiry() {
        String token = (String) restTemplate.postForEntity("/api/auth/register",
                registerRequest("restart_user", "restart@example.com", "password123"), Map.class)
                .getBody().get("token");

        // A fresh service instance has no memory of the login, like the backend after a restart.
        var restarted = new DatabaseTokenService(sessionRepository, userRepository, 30);
        assertThat(restarted.resolveUserId("Bearer " + token)).isPresent();
        assertThat(sessionRepository.findAll()).noneMatch(session -> session.getTokenHash().equals(token));

        var user = userRepository.findByUsername("restart_user").orElseThrow();
        sessionRepository.save(new UserSession(
                "0".repeat(64), user, Instant.now().minusSeconds(7200), Instant.now().minusSeconds(60)));
        assertThat(sessionRepository.findActiveUserId("0".repeat(64), Instant.now())).isEmpty();
    }
}
