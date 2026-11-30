CREATE TABLE IF NOT EXISTS public.admin_invitations (
    token_hash varchar(64) PRIMARY KEY,
    email varchar(255) NOT NULL,
    invited_by bigint NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at timestamptz
);
