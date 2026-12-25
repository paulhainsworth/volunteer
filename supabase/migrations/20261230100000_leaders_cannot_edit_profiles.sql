-- Only the volunteer or an administrator can change a profile. A leader's phone edit is saved on the signup.
-- Production had this policy from an earlier manual script; no migration in this repository created it.
DROP POLICY IF EXISTS "Users, admins, or leaders can update profiles" ON public.profiles;
