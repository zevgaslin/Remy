package com.remy.backend.repository;

import com.remy.backend.model.AdminInvitation;
import jakarta.persistence.LockModeType;
import java.util.Optional;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;

public interface AdminInvitationRepository extends JpaRepository<AdminInvitation, String> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select i from AdminInvitation i where i.tokenHash = :hash")
    Optional<AdminInvitation> findForRedemption(@Param("hash") String hash);
}
