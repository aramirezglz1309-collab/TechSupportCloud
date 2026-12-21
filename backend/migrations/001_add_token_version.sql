-- TechSupport Cloud
-- Migracion 001: Versionado de sesiones JWT
-- Objetivo: invalidar sesiones anteriores ante cambios de permisos

USE techsupportcloud;

ALTER TABLE users
ADD COLUMN token_version INT UNSIGNED NOT NULL DEFAULT 1
AFTER is_active;