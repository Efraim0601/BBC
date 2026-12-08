-- An accountant may consult and print report cards, but the academic screen
-- first reads the current session and its reporting periods.  Without this
-- narrow read action the role could see the Academic menu yet could not pick
-- S1, a term, or an annual result.  This grants no session-management or
-- grade-entry authority.

DELETE FROM permission_role_action
 WHERE role_code = 'accountant'
   AND action_code = 'SESSION_VIEW'
   AND effective_from IS NULL
   AND effective_to IS NULL;

INSERT INTO permission_role_action
    (school_id, role_code, action_code, effect, scope_mode, is_permanent, reason)
SELECT s.id, 'accountant', 'SESSION_VIEW', 'ALLOW', 'SCHOOL_ALL', true,
       'Accountant reads the active academic session and reporting periods for report-card printing'
  FROM school s;

INSERT INTO permission_action_grant (school_id, role_code, action_code, allowed)
SELECT s.id, 'accountant', 'SESSION_VIEW', true
  FROM school s
ON CONFLICT (school_id, role_code, action_code)
DO UPDATE SET allowed = EXCLUDED.allowed;

DELETE FROM permission_role_template_rule
 WHERE template_code = 'accountant'
   AND action_code = 'SESSION_VIEW';

INSERT INTO permission_role_template_rule
    (template_code, action_code, effect, scope_mode, is_permanent, reason, display_order)
VALUES
    ('accountant', 'SESSION_VIEW', 'ALLOW', 'SCHOOL_ALL', true,
     'Read active academic session and reporting periods for report-card printing', 83);
