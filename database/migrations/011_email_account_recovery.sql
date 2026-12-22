ALTER TABLE users ADD COLUMN auth_version integer NOT NULL DEFAULT 0;
ALTER TABLE admin_users ADD COLUMN auth_version integer NOT NULL DEFAULT 0;
CREATE TABLE account_recovery (
 scope text NOT NULL CHECK(scope IN ('public','admin')), email citext NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('password','identity')),
 challenge_id uuid NOT NULL UNIQUE, account_id bigint, code_hash text NOT NULL,
 expires_at timestamptz NOT NULL, attempts integer NOT NULL DEFAULT 0,
 consumed_at timestamptz, requested_at timestamptz NOT NULL DEFAULT now(),
 window_start timestamptz NOT NULL DEFAULT now(), sends integer NOT NULL DEFAULT 1,
 PRIMARY KEY(scope,email,purpose)
);
