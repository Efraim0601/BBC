-- Adresse de messagerie professionnelle portée directement par un compte BBC,
-- pour les comptes sans fiche employé (administrateurs, direction…).
-- Pour un compte lié à un employé, employee.mailbox_address reste prioritaire.
ALTER TABLE app_user ADD COLUMN IF NOT EXISTS mailbox_address VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS ux_app_user_mailbox_address
    ON app_user (lower(mailbox_address))
    WHERE mailbox_address IS NOT NULL;
