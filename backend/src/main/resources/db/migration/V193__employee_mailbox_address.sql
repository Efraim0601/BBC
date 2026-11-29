-- Adresse de messagerie professionnelle (Mailcow) attribuée à un employé.
-- Distincte de employee.email, qui reste l'adresse personnelle de contact
-- utilisée pour l'envoi des identifiants BBC. Renseignée par l'exploitation
-- lors de la création des boîtes ; NULL = pas de boîte professionnelle.
ALTER TABLE employee ADD COLUMN IF NOT EXISTS mailbox_address VARCHAR(255);

CREATE UNIQUE INDEX IF NOT EXISTS ux_employee_mailbox_address
    ON employee (lower(mailbox_address))
    WHERE mailbox_address IS NOT NULL;
